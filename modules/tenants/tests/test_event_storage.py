"""The event's storage setting (plan #949 Task 2, Q1 B; Review Focus 7): set by the event's
admins and the superadmin, tested before it is saved, its secret sealed and never read back."""

from __future__ import annotations

import json
import logging
from typing import Any

import pytest
from conftest import SUPERADMIN_HOST, Env, make_tenant, sign_in_superadmin
from lanstage_kit import SecretUndecryptable

from lanstage_tenants import event_storage

HOST = "alpha.example.org"
SECRET = "s3cr3t-key-never-shown"
PATH = "/api/tenants/current/storage/target"
SETTING: dict[str, Any] = {
    "kind": "s3",
    "endpoint": "https://bucket.example.test",
    "region": "eu-north-1",
    "bucket": "events",
    "prefix": "alpha/",
    "path_style": True,
    "access_key_id": "AKID1",
    "secret": SECRET,
}


async def _put(env: Env, body: dict[str, Any], headers: dict[str, str]) -> Any:
    async with env.client(HOST) as c:
        return await c.put(PATH, json=body, headers=headers)


async def _admin(env: Env) -> dict[str, str]:
    await make_tenant(env.db, "alpha", HOST, admins=("u_admin",))
    return env.rights.sign_in("u_admin")


async def _sealed(env: Env) -> list[Any]:
    async with env.db.tenant("alpha") as conn:
        return list(await conn.fetch("SELECT * FROM storage_targets ORDER BY id"))


async def test_event_admin_sets_s3_storage(env: Env) -> None:
    admin = await _admin(env)
    r = await _put(env, SETTING | {"version": 0}, admin)
    assert r.status_code == 200, r.text
    got = r.json()
    assert got["kind"] == "s3" and got["set_by"] == "event" and got["secret_set"] is True
    assert got["tested_at"] and got["version"] > 0
    assert env.bucket.methods() == ["PUT", "HEAD", "DELETE"]
    assert env.bucket.seen[0].key.startswith("alpha/lanstage-test/")
    async with env.client(HOST) as c:
        read = (await c.get(PATH, headers=admin)).json()
    assert read == got


async def test_event_with_no_setting_reads_platform(env: Env) -> None:
    admin = await _admin(env)
    async with env.client(HOST) as c:
        assert (await c.get(PATH, headers=admin)).json() == {"kind": "platform", "version": 0}


async def test_without_right_cannot_set_storage(env: Env) -> None:
    await make_tenant(env.db, "alpha", HOST)
    other = env.rights.sign_in("u_other", "tenants.access.write")
    async with env.client(HOST) as c:
        answers = [
            await c.get(PATH, headers=other),
            await c.post(f"{PATH}/test", json=SETTING, headers=other),
            await c.put(PATH, json=SETTING | {"version": 0}, headers=other),
        ]
    assert [(r.status_code, r.json()["error"]["code"]) for r in answers] == [
        (403, "missing_right")
    ] * 3
    assert env.bucket.seen == []


async def test_right_holder_sets_storage(env: Env) -> None:
    await make_tenant(env.db, "alpha", HOST)
    writer = env.rights.sign_in("u_writer", "tenants.event.write")
    assert (await _put(env, SETTING | {"version": 0}, writer)).status_code == 200


async def test_failed_test_saves_nothing(env: Env) -> None:
    admin = await _admin(env)
    first = (await _put(env, SETTING | {"version": 0}, admin)).json()
    env.bucket.fail["PUT"] = 403
    r = await _put(env, SETTING | {"version": first["version"], "bucket": "other"}, admin)
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "storage_test_failed"
    assert r.json()["error"]["test"] == {"step": "put", "code": "denied"}
    rows = await _sealed(env)
    assert len(rows) == 1 and rows[0]["retired_at"] is None and rows[0]["bucket"] == "events"


async def test_superadmin_sets_storage_on_registry(env: Env) -> None:
    await make_tenant(env.db, "alpha", HOST)
    sa = await sign_in_superadmin(env)
    env.addresses["minio.example.test"] = ["10.0.0.5"]
    setting = SETTING | {"endpoint": "http://minio.example.test:9000"}
    async with env.client(SUPERADMIN_HOST) as c:
        r = await c.patch(
            "/api/tenants/registry/alpha", json={"revision": 1, "storage": setting}, headers=sa
        )
        assert r.status_code == 200, r.text
        assert r.json()["storage"]["set_by"] == "platform"
        assert r.json()["storage"]["endpoint"] == "http://minio.example.test:9000"
        listed = (await c.get("/api/tenants/registry", headers=sa)).json()["tenants"]
    assert listed[0]["storage"]["kind"] == "s3"
    assert env.bucket.seen[0].url.startswith("http://10.0.0.5:9000/")


async def test_event_admin_cannot_set_http_or_private(env: Env) -> None:
    admin = await _admin(env)
    r = await _put(env, SETTING | {"version": 0, "endpoint": "http://minio.example.test"}, admin)
    assert r.status_code == 400
    env.addresses["bucket.example.test"] = ["172.18.0.3"]
    r = await _put(env, SETTING | {"version": 0}, admin)
    assert r.status_code == 422
    assert r.json()["error"]["test"] == {"step": "resolve", "code": "blocked"}
    assert env.bucket.seen == []


async def test_secret_never_read_back(env: Env, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    admin = await _admin(env)
    sa = await sign_in_superadmin(env)
    async with env.client(HOST) as c:
        tested = await c.post(f"{PATH}/test", json=SETTING, headers=admin)
        saved = await c.put(PATH, json=SETTING | {"version": 0}, headers=admin)
        read = await c.get(PATH, headers=admin)
        audit = await c.get("/api/tenants/current/audit", headers=admin)
    async with env.client(SUPERADMIN_HOST) as c:
        registry = await c.get("/api/tenants/registry/alpha", headers=sa)
        platform = await c.get("/api/tenants/audit?tenant_id=alpha", headers=sa)
    sealed = (await _sealed(env))[0]["secret_sealed"]
    seen = " ".join(
        [r.text for r in (tested, saved, read, audit, registry, platform)]
        + [json.dumps(d) for _, d in env.event_data()]
        + [r.getMessage() for r in caplog.records]
    )
    assert tested.json()["ok"] is True
    assert SECRET not in seen and sealed not in seen
    assert SECRET not in sealed


async def test_secret_sealed_with_tenant_aad(env: Env) -> None:
    admin = await _admin(env)
    await _put(env, SETTING | {"version": 0}, admin)
    row = (await _sealed(env))[0]
    box = env.deps.buckets.box
    assert box.open_text(row["secret_sealed"], f"tenants:storage:alpha:{row['id']}") == SECRET
    with pytest.raises(SecretUndecryptable):
        box.open_text(row["secret_sealed"], f"tenants:storage:beta:{row['id']}")


async def test_put_without_secret_keeps_it(env: Env) -> None:
    admin = await _admin(env)
    first = (await _put(env, SETTING | {"version": 0}, admin)).json()
    keep = {k: v for k, v in SETTING.items() if k != "secret"} | {"region": "eu-west-1"}
    r = await _put(env, keep | {"version": first["version"]}, admin)
    assert r.status_code == 200, r.text
    rows = await _sealed(env)
    current = rows[-1]
    assert current["region"] == "eu-west-1"
    aad = event_storage.aad("alpha", current["id"])
    assert env.deps.buckets.box.open_text(current["secret_sealed"], aad) == SECRET


@pytest.mark.parametrize(
    "change",
    [
        {"endpoint": "https://elsewhere.example.test"},
        {"bucket": "another"},
        {"access_key_id": "AKID2"},
        {"prefix": "beta/"},
    ],
)
async def test_new_endpoint_needs_secret(env: Env, change: dict[str, str]) -> None:
    admin = await _admin(env)
    first = (await _put(env, SETTING | {"version": 0}, admin)).json()
    env.bucket.seen.clear()
    moved = {k: v for k, v in SETTING.items() if k != "secret"} | change
    async with env.client(HOST) as c:
        tested = await c.post(f"{PATH}/test", json=moved, headers=admin)
        saved = await c.put(PATH, json=moved | {"version": first["version"]}, headers=admin)
    for r in (tested, saved):
        assert (r.status_code, r.json()["error"]["code"]) == (422, "secret_required")
    assert env.bucket.seen == []


async def test_stale_version_conflicts(env: Env) -> None:
    admin = await _admin(env)
    await _put(env, SETTING | {"version": 0}, admin)
    r = await _put(env, SETTING | {"version": 0}, admin)
    assert (r.status_code, r.json()["error"]["code"]) == (409, "version_conflict")


async def test_change_retires_old_target(env: Env) -> None:
    admin = await _admin(env)
    first = (await _put(env, SETTING | {"version": 0}, admin)).json()
    second = (await _put(env, SETTING | {"version": first["version"], "prefix": ""}, admin)).json()
    rows = await _sealed(env)
    assert [r["id"] for r in rows] == [first["version"], second["version"]]
    assert rows[0]["retired_at"] is not None and rows[1]["retired_at"] is None


async def test_back_to_platform_retires_target(env: Env) -> None:
    admin = await _admin(env)
    first = (await _put(env, SETTING | {"version": 0}, admin)).json()
    env.bucket.seen.clear()
    r = await _put(env, {"kind": "platform", "version": first["version"]}, admin)
    assert r.json() == {"kind": "platform", "version": 0}
    assert env.bucket.seen == []
    assert (await _sealed(env))[0]["retired_at"] is not None


@pytest.mark.parametrize(
    "change",
    [
        {"endpoint": "ftp://bucket.example.test"},
        {"endpoint": "https://u:p@bucket.example.test"},
        {"endpoint": "https://"},
        {"endpoint": "https://bucket.example.test/path"},
        {"endpoint": "https://bucket.example.test?x=1"},
        {"bucket": "under_score"},
        {"prefix": "a/../b/"},
        {"prefix": "no-slash"},
        {"region": "EU"},
        {"secret": ""},
        {"extra": 1},
    ],
)
async def test_invalid_setting_rejected(env: Env, change: dict[str, Any]) -> None:
    admin = await _admin(env)
    r = await _put(env, SETTING | {"version": 0} | change, admin)
    assert (r.status_code, r.json()["error"]["code"]) == (400, "invalid_request")


async def test_storage_change_audited_and_emitted(env: Env) -> None:
    admin = await _admin(env)
    await _put(env, SETTING | {"version": 0}, admin)
    changed = [
        d for stream, d in env.event_data() if stream == "t:alpha:events:tenants" and "changed" in d
    ]
    assert changed[-1]["changed"] == ["storage"] and changed[-1]["actor_user_id"] == "u_admin"
    async with env.db.tenant("alpha") as conn:
        rows = await conn.fetch("SELECT action, changes FROM audit ORDER BY time")
    actions = [r["action"] for r in rows]
    assert actions == ["tenants.storage.tested", "tenants.tenant.changed"]
    storage = json.loads(rows[1]["changes"])["storage"]
    assert storage["old"] == {"kind": "platform", "version": 0}
    assert storage["new"]["bucket"] == "events" and "secret" not in storage["new"]


async def test_tests_rate_limited(env: Env) -> None:
    admin = await _admin(env)
    async with env.client(HOST) as c:
        answers = [
            (await c.post(f"{PATH}/test", json=SETTING, headers=admin)).status_code
            for _ in range(11)
        ]
        saved = await c.put(PATH, json=SETTING | {"version": 0}, headers=admin)
    assert answers == [200] * 10 + [429]
    assert (saved.status_code, saved.json()["error"]["code"]) == (429, "rate_limited")
