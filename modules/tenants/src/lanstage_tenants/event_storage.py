"""The event's storage setting (plan #949 Task 2; contracts/tenants.md, Event storage): where the
event's uploads go, the platform volume or the event's own S3 bucket.

The secret is sealed with the kit's SecretBox (aad `tenants:storage:<tenant>:<target id>`) and
never leaves this module: no read, audit entry, event or error carries it. A stored secret goes
only where it was tested: a setting that leaves `secret` out reuses the stored one only for the
same endpoint, bucket, prefix and key id, so whoever can open the form cannot send the event's key
to an address of their own, nor to another event's prefix in a shared bucket. A change retires the
current target and inserts a new one (Q3 A): files already in the old bucket keep pointing at it
until they are gone; files still waiting follow the change.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from datetime import datetime
from typing import Any
from urllib.parse import urlsplit

from lanstage_kit import KitError

from . import audit, core, s3, storage_guard
from .deps import Deps
from .model import bad_request, conflict, iso

_BUCKET = re.compile(r"[a-z0-9.-]{3,63}")
_REGION = re.compile(r"[a-z0-9-]{1,32}")
FIELDS = {"kind", "endpoint", "region", "bucket", "prefix", "path_style", "access_key_id", "secret"}
TESTS_PER_WINDOW = 10
TEST_WINDOW = "10 minutes"


def aad(tenant_id: str, target_id: int) -> str:
    return f"tenants:storage:{tenant_id}:{target_id}"


def _text(value: object, field: str, low: int, high: int) -> str:
    if not isinstance(value, str) or not low <= len(value) <= high:
        raise bad_request(f"{field}: {low}-{high} characters")
    return value


def _endpoint(value: object, *, https_only: bool) -> str:
    text = _text(value, "endpoint", 8, 300)
    try:
        url = urlsplit(text)
        url.port  # noqa: B018 -- raises on a bad port
    except ValueError as e:
        raise bad_request("endpoint: a URL like https://s3.example.com") from e
    schemes = ("https",) if https_only else ("http", "https")
    if (
        url.scheme not in schemes
        or not url.hostname
        or "@" in url.netloc
        or url.path not in ("", "/")
        or url.query
        or url.fragment
        or text.endswith("?")
        or text.endswith("#")
    ):
        raise bad_request(
            "endpoint: " + ("https" if https_only else "http or https") + " and a host only"
        )
    return f"{url.scheme}://{url.netloc.lower()}"


def parse_setting(body: object, *, event: bool) -> dict[str, Any] | None:
    """A `StorageSetting`: None for the platform, else the bucket's fields (`secret` may be
    missing: keep the stored one). An event admin's endpoint must be https (the guard, Task 3)."""
    if not isinstance(body, Mapping) or set(body) - FIELDS:
        raise bad_request("storage: kind platform, or kind s3 with the bucket's fields")
    if body.get("kind") == "platform" and set(body) == {"kind"}:
        return None
    if body.get("kind") != "s3":
        raise bad_request("storage.kind: platform or s3")
    prefix = body.get("prefix", "")
    if not isinstance(prefix, str) or len(prefix) > 200 or ".." in prefix or prefix.startswith("/"):
        raise bad_request("prefix: at most 200 characters, no .. and no leading /")
    if prefix and not prefix.endswith("/"):
        raise bad_request("prefix: empty or ending in /")
    bucket, region = body.get("bucket"), body.get("region")
    if not isinstance(bucket, str) or not _BUCKET.fullmatch(bucket):
        raise bad_request("bucket: 3-63 characters of a-z, 0-9, . and -")
    if not isinstance(region, str) or not _REGION.fullmatch(region):
        raise bad_request("region: 1-32 characters of a-z, 0-9 and -")
    path_style = body.get("path_style", True)
    if not isinstance(path_style, bool):
        raise bad_request("path_style: true or false")
    out = {
        "endpoint": _endpoint(body.get("endpoint"), https_only=event),
        "region": region,
        "bucket": bucket,
        "prefix": prefix,
        "path_style": path_style,
        "access_key_id": _text(body.get("access_key_id"), "access_key_id", 1, 128),
    }
    if "secret" in body:
        out["secret"] = _text(body["secret"], "secret", 1, 256)
    return out


def read_shape(row: Mapping[str, Any] | None) -> dict[str, Any]:
    """`StorageTarget`: the setting without its secret."""
    if row is None:
        return {"kind": "platform", "version": 0}
    return {
        "kind": "s3",
        "endpoint": row["endpoint"],
        "region": row["region"],
        "bucket": row["bucket"],
        "prefix": row["prefix"],
        "path_style": row["path_style"],
        "access_key_id": row["access_key_id"],
        "secret_set": True,
        "tested_at": iso(row["tested_at"]),
        "set_by": row["set_by"],
        "version": row["id"],
    }


async def current_row(conn: Any) -> Any:
    """Needs `conn` in the tenant's transaction."""
    return await conn.fetchrow("SELECT * FROM storage_targets WHERE retired_at IS NULL")


def _target(row: Mapping[str, Any], secret: str) -> s3.Target:
    return s3.Target(
        endpoint=row["endpoint"],
        region=row["region"],
        bucket=row["bucket"],
        prefix=row["prefix"],
        path_style=row["path_style"],
        access_key_id=row["access_key_id"],
        secret=secret,
    )


async def target_by_id(d: Deps, conn: Any, tenant_id: str, target_id: int) -> tuple[s3.Target, str]:
    """The target and its `set_by`, retired ones too (their files still live there)."""
    row = await conn.fetchrow("SELECT * FROM storage_targets WHERE id = $1", target_id)
    if row is None:
        raise KitError("no such storage target", status=404, code="not_found")
    secret = d.buckets.box.open_text(row["secret_sealed"], aad(tenant_id, row["id"]))
    return _target(row, secret), row["set_by"]


def with_secret(
    d: Deps, tenant_id: str, setting: Mapping[str, Any], current: Mapping[str, Any] | None
) -> s3.Target:
    if "secret" in setting:
        return _target(setting, setting["secret"])
    same = current is not None and all(
        current[k] == setting[k] for k in ("endpoint", "bucket", "prefix", "access_key_id")
    )
    if not same or current is None:
        raise KitError(
            "a new endpoint, bucket, prefix or access key needs its secret key",
            status=422,
            code="secret_required",
        )
    stored = d.buckets.box.open_text(current["secret_sealed"], aad(tenant_id, current["id"]))
    return _target(setting, stored)


async def refused_hosts(conn: Any, d: Deps) -> set[str]:
    """The platform's own hostnames: an event's bucket is never one of them."""
    rows = await conn.fetch("SELECT hostname FROM hostnames")
    return {r["hostname"] for r in rows} | set(d.reserved_hosts)


async def run_test(
    d: Deps,
    tenant_id: str,
    target: s3.Target,
    set_by: str,
    actor: Mapping[str, Any],
    refused: set[str],
) -> dict[str, Any]:
    """Test connection, limited and audited (`tenants.storage.tested`: the address and the
    result, never the secret). Every save runs it too, so the limit holds for saves as well."""
    async with d.db.tenant(tenant_id) as conn:
        recent = await conn.fetchval(
            "SELECT count(*) FROM audit WHERE action = 'tenants.storage.tested'"
            f" AND time > now() - interval '{TEST_WINDOW}'"
        )
    if recent >= TESTS_PER_WINDOW:
        raise KitError(
            f"at most {TESTS_PER_WINDOW} storage tests in {TEST_WINDOW}; try again soon",
            status=429,
            code="rate_limited",
        )
    now = core.now()
    result = await storage_guard.connection_test(
        d.buckets.http,
        target,
        set_by=set_by,
        resolve=d.buckets.resolve,
        refused_hosts=refused,
        now=now,
    )
    if result["ok"]:
        result["tested_at"] = iso(now)
    async with d.db.tenant(tenant_id) as conn:
        await audit.append(
            conn,
            tenant_id,
            actor,
            "tenants.storage.tested",
            {"type": "tenant", "id": tenant_id},
            {"endpoint": target.endpoint, "bucket": target.bucket, "result": result},
        )
    return result


class StorageTestFailed(KitError):
    """422 with the failed step and its code in `error.test`, so a form can say which."""

    status = 422
    code = "storage_test_failed"

    def __init__(self, result: Mapping[str, Any]) -> None:
        super().__init__(
            f"the storage test failed at {result['step']} ({result['code']}); nothing was saved"
        )
        self.test = {"step": result["step"], "code": result["code"]}

    def to_body(self) -> dict[str, Any]:
        body = super().to_body()
        body["error"]["test"] = self.test
        return body


async def save(
    d: Deps,
    conn: Any,
    tenant_id: str,
    setting: Mapping[str, Any] | None,
    target: s3.Target | None,
    *,
    set_by: str,
    tested_at: datetime,
    actor: Mapping[str, Any],
    actor_user_id: str | None,
    outbox: core.Outbox,
) -> None:
    """In the tenant's transaction, with its registry row locked by the caller."""
    old = await current_row(conn)
    if old is None and setting is None:
        return
    if old is not None:
        await conn.execute("UPDATE storage_targets SET retired_at = now() WHERE id = $1", old["id"])
    new = None
    if setting is not None and target is not None:
        new_id = await conn.fetchval("SELECT nextval('storage_targets_id_seq')")
        new = await conn.fetchrow(
            "INSERT INTO storage_targets (id, endpoint, region, bucket, prefix, path_style,"
            " access_key_id, secret_sealed, set_by, tested_at)"
            " VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *",
            new_id,
            target.endpoint,
            target.region,
            target.bucket,
            target.prefix,
            target.path_style,
            target.access_key_id,
            d.buckets.box.seal(target.secret, aad(tenant_id, new_id)),
            set_by,
            tested_at,
        )
    await _redirect_waiting(conn, old, new)
    revision = await conn.fetchval(
        "UPDATE tenants SET revision = revision + 1 WHERE id = $1 RETURNING revision", tenant_id
    )
    await audit.append(
        conn,
        tenant_id,
        actor,
        "tenants.tenant.changed",
        {"type": "tenant", "id": tenant_id},
        {"storage": {"old": read_shape(old), "new": read_shape(new)}},
    )
    outbox.tenant(
        tenant_id,
        "tenants.tenant.changed",
        {"changed": ["storage"], "revision": revision, "actor_user_id": actor_user_id},
    )


def same_place(a: Mapping[str, Any], b: Mapping[str, Any]) -> bool:
    """Two targets that put a file under the same object key: a secret rotation, or a change of
    region or path style only."""
    return all(a[k] == b[k] for k in ("endpoint", "bucket", "prefix"))


async def _redirect_waiting(conn: Any, old: Mapping[str, Any] | None, new: Any) -> None:
    """Files still waiting have not reached the old bucket, so they follow the new setting: back
    on the platform they stay where they are (their bytes were never released), and for a new
    bucket they go there. A new generation makes an upload under way lose, as a module's call
    does; one that was going to the old bucket then deletes what it wrote there. A setting that
    keeps the place keeps the generation and the claim: an upload under way writes the very key
    the new one would, so it finishes (#1343). Either way the files retry at once with no error,
    since a new secret is how an organiser answers a revoked key's `denied`."""
    if new is None:
        await conn.execute("DELETE FROM storage_items WHERE state = 'pending'")
        return
    target_id = new["id"]
    if old is not None and same_place(old, new):
        await conn.execute(
            "UPDATE storage_items SET target_id = $1, attempts = 0, next_try_at = now(),"
            " last_error = NULL, failing_since = NULL, updated_at = now() WHERE state = 'pending'",
            target_id,
        )
        return
    await conn.execute(
        "UPDATE storage_items SET target_id = $1, generation = generation + 1, attempts = 0,"
        " next_try_at = now(), claimed_until = NULL, last_error = NULL, failing_since = NULL,"
        " updated_at = now() WHERE state = 'pending'",
        target_id,
    )


def check_version(body: Mapping[str, Any], current: Mapping[str, Any] | None) -> None:
    version = body.get("version")
    if not isinstance(version, int) or isinstance(version, bool) or version < 0:
        raise bad_request("version: the storage target's version you read")
    if version != (0 if current is None else current["id"]):
        raise conflict("version_conflict", "the storage setting changed meanwhile; read it again")
