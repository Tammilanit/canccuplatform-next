"""The superadmin's registry: tenants and the platform audit (contracts/tenants.md, Superadmin).

Every path here answers 404 on any hostname but the superadmin's (Caller.superadmin).
"""

from __future__ import annotations

import secrets
from typing import Any

import asyncpg
import httpx
from lanstage_kit import KitError
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import audit, core, event_storage, model
from .deps import Deps, deps
from .model import bad_request, body_of, conflict, not_found
from .users import USER_ID, AdminUser

DEFAULT_QUOTA = 2_147_483_648
"""2 GiB, as the column's default (migrations/002_storage.sql)."""


async def _registry_tenant(d: Deps, tid: str) -> dict[str, Any]:
    """The registry's `Tenant`: the event's row plus its `storage` (a `StorageTarget`)."""
    async with d.db.tenant(tid) as conn:
        result = await core.full_tenant(conn, tid)
        result["storage"] = event_storage.read_shape(await event_storage.current_row(conn))
    return result


async def _first_admins(d: Deps, raw: object) -> list[tuple[str, AdminUser | None]]:
    """Each first admin, with admin's word for anyone this module has no row of yet (#1616).
    Asked before anything is written, so an id admin does not know makes no event."""
    if not isinstance(raw, list) or not all(isinstance(a, str) for a in raw):
        raise bad_request("admin_user_ids: a list of user ids")
    async with d.db.platform() as conn:
        rows = await conn.fetch("SELECT id FROM users WHERE id = ANY($1::text[])", raw)
    have = {r["id"] for r in rows}
    named: list[tuple[str, AdminUser | None]] = []
    for user_id in dict.fromkeys(raw):
        if user_id in have:
            named.append((user_id, None))
            continue
        if USER_ID.fullmatch(user_id) is None:  # it goes into admin's URL as a path segment
            raise not_found()
        try:
            known = await d.users.get(user_id)
        except httpx.HTTPError as exc:
            raise KitError("users are unavailable", status=503, code="unavailable") from exc
        if known is None:
            raise not_found()
        named.append((user_id, known))
    return named


async def _user_row(conn: Any, known: AdminUser) -> None:
    """A row by their Discord id, as `add_superadmin` makes one: no superadmin flag and two-factor
    unknown, so it opens nothing on the superadmin hostname, only the event-admin role."""
    await conn.execute(
        "INSERT INTO users (id, discord_id, name, audit_ref) VALUES ($1, $2, $3, $4)"
        " ON CONFLICT DO NOTHING",
        known.id,
        known.discord_user_id,
        known.name,
        "aud_" + secrets.token_hex(12),
    )
    if await conn.fetchval("SELECT 1 FROM users WHERE id = $1", known.id):
        return
    # Their Discord id's row under another id (the shell's, before they sign in on the
    # superadmin hostname) is theirs: it takes their id, as that sign-in would. The role is read
    # by the session's id, so naming the row's old id would open nothing to them.
    try:
        async with conn.transaction():  # a savepoint: the refusal below rolls back the event
            await conn.execute(
                "UPDATE users SET id = $1 WHERE discord_id = $2", known.id, known.discord_user_id
            )
    except (asyncpg.UniqueViolationError, asyncpg.ForeignKeyViolationError) as exc:
        # Another event names the old id as its admin: the row keeps it, and so does that event.
        raise conflict("user_conflict", "this person's row is another event's admin") from exc


async def list_tenants(request: Request) -> Response:
    d = deps(request)
    await d.caller.superadmin(request)
    async with d.db.platform() as conn:
        ids = [r["id"] for r in await conn.fetch("SELECT id FROM tenants ORDER BY id")]
    return JSONResponse({"tenants": [await _registry_tenant(d, tid) for tid in ids]})


async def create_tenant(request: Request) -> Response:
    d = deps(request)
    session = await d.caller.superadmin(request)
    body = await body_of(request)
    tid = model.check_tenant_id(body.get("id"))
    name = model.check_name(body.get("name"))
    zone = model.check_time_zone(body.get("time_zone"))
    starts = model.parse_time(body.get("starts_at"), "starts_at")
    ends = model.parse_time(body.get("ends_at"), "ends_at")
    if starts and ends and ends < starts:
        raise bad_request("ends_at is before starts_at")
    venue_id = body.get("venue_id")
    series_id = body.get("series_id")
    for value, field in ((venue_id, "venue_id"), (series_id, "series_id")):
        if value is not None:
            model.check_id(value, field)
    quota = model.check_storage_bytes(
        body.get("storage_quota_bytes", DEFAULT_QUOTA), "storage_quota_bytes"
    )
    admins = await _first_admins(d, body.get("admin_user_ids", []))
    outbox = core.Outbox()
    async with d.db.tenant(tid) as conn:
        # Ids are never reused, so held hostnames and old links never reach a new event.
        held = await conn.fetchval("SELECT 1 FROM hostnames WHERE tenant_id = $1 LIMIT 1", tid)
        if held or await conn.fetchval("SELECT 1 FROM tenants WHERE id = $1", tid):
            raise conflict("tenant_exists", "this id is or was in use")
        if venue_id and not await conn.fetchval("SELECT 1 FROM venues WHERE id = $1", venue_id):
            raise not_found()
        await conn.execute(
            "INSERT INTO tenants (id, name, time_zone, starts_at, ends_at, venue_id, series_id,"
            " storage_quota_bytes) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
            tid,
            name,
            zone,
            starts,
            ends,
            venue_id,
            series_id,
            quota,
        )
        actor = await audit.user_actor(conn, session.user_id)
        await audit.append(
            conn,
            None,
            actor,
            "tenants.tenant.created",
            {"type": "tenant", "id": tid},
            {"name": name},
        )
        outbox.platform("tenants.tenant.created", {"tenant_id": tid, "status": "draft"})
        for user_id, known in admins:
            if known is not None:
                await _user_row(conn, known)
            elif not await conn.fetchval("SELECT 1 FROM users WHERE id = $1", user_id):
                raise not_found()
            await conn.execute(
                "INSERT INTO event_admins (user_id) VALUES ($1) ON CONFLICT DO NOTHING", user_id
            )
            await audit.append(
                conn, tid, actor, "tenants.admin.added", {"type": "user", "id": user_id}
            )
            outbox.tenant(
                tid, "tenants.admin.added", {"user_id": user_id, "actor_user_id": session.user_id}
            )
        if venue_id:
            changed = await core.copy_venue_in(conn, tid, venue_id, d.files, actor, outbox)
            outbox.tenant(
                tid,
                "tenants.venue_info.changed",
                {
                    "changed": changed,
                    "copied": True,
                    "actor_user_id": session.user_id,
                },
            )
    await outbox.publish(d.bus)
    return JSONResponse(await _registry_tenant(d, tid), status_code=201)


async def get_tenant(request: Request) -> Response:
    d = deps(request)
    await d.caller.superadmin(request)
    async with d.db.platform() as conn:
        tid = request.path_params["tenant_id"]
        if not await conn.fetchval("SELECT 1 FROM tenants WHERE id = $1", tid):
            raise not_found()
    return JSONResponse(await _registry_tenant(d, tid))


async def _registry_write(request: Request, action: str) -> Response:
    d = deps(request)
    session = await d.caller.superadmin(request)
    body = await body_of(request)
    tid = request.path_params["tenant_id"]
    outbox = core.Outbox()
    async with d.db.platform() as conn:
        if not await conn.fetchval("SELECT 1 FROM tenants WHERE id = $1", tid):
            raise not_found()
    storage = None
    if action == "patch" and "storage" in body:
        storage = await _tested_storage(d, tid, body.pop("storage"), session.user_id)
    async with d.db.tenant(tid) as conn:
        actor = await audit.user_actor(conn, session.user_id)
        if action == "patch":
            # The quota is the superadmin's alone: event admins never set it (current.py).
            allowed = (
                core.EVENT_FIELDS
                | core.ACCESS_FIELDS
                | {
                    "venue_id",
                    "series_id",
                    "storage_quota_bytes",
                    # The superadmin's alone, like the event's private storage endpoint.
                    "wiki_lan_hostname",
                }
            )
            # patch_tenant locks the row and checks `revision`, which covers `storage` too.
            await core.patch_tenant(
                conn, tid, body, allowed, actor, session.user_id, d.files, outbox
            )
            if storage is not None:
                setting, target = storage
                await event_storage.save(
                    d,
                    conn,
                    tid,
                    setting,
                    target,
                    set_by="platform",
                    tested_at=core.now(),
                    actor=actor,
                    actor_user_id=session.user_id,
                    outbox=outbox,
                )
        else:
            await core.change_status(conn, tid, body, actor, session.user_id, outbox)
    await outbox.publish(d.bus)
    return JSONResponse(await _registry_tenant(d, tid))


async def _tested_storage(d: Deps, tid: str, raw: object, user_id: str) -> tuple[Any, Any]:
    """The superadmin's setting (Q1 A): http and private addresses allowed (a MinIO at the
    venue), tested like the event's own before it is saved."""
    setting = event_storage.parse_setting(raw, event=False)
    async with d.db.tenant(tid) as conn:
        current = await event_storage.current_row(conn)
        refused = await event_storage.refused_hosts(conn, d)
        actor = await audit.user_actor(conn, user_id)
    if setting is None:
        return None, None
    target = event_storage.with_secret(d, tid, setting, current)
    result = await event_storage.run_test(d, tid, target, "platform", actor, refused)
    if not result["ok"]:
        raise event_storage.StorageTestFailed(result)
    return setting, target


async def patch_tenant(request: Request) -> Response:
    return await _registry_write(request, "patch")


async def post_status(request: Request) -> Response:
    return await _registry_write(request, "status")


async def read_audit(request: Request) -> Response:
    d = deps(request)
    await d.caller.superadmin(request)
    before, limit = audit.page_args(request.query_params)
    tid = request.query_params.get("tenant_id")
    platform = request.query_params.get("platform") == "true"
    if platform == (tid is not None):
        raise bad_request("give either tenant_id or platform=true")
    page: dict[str, Any]
    if tid is None:
        async with d.db.platform() as conn:
            page = await audit.read(conn, None, before, limit)
    else:
        async with d.db.tenant(model.check_tenant_id(tid)) as conn:
            page = await audit.read(conn, tid, before, limit)
    return JSONResponse(page)


# Deleting a tenant (`DELETE /api/tenants/registry/{tenant_id}`, #150) goes here. It must delete
# the event's `storage_counts` rows with the tenant (contracts/tenants.md, Storage quota, Clone and
# delete), once every module has deleted the event's files; the migration grants no DELETE yet.
ROUTES = [
    Route("/api/tenants/registry", list_tenants, methods=["GET"]),
    Route("/api/tenants/registry", create_tenant, methods=["POST"]),
    Route("/api/tenants/registry/{tenant_id}", get_tenant, methods=["GET"]),
    Route("/api/tenants/registry/{tenant_id}", patch_tenant, methods=["PATCH"]),
    Route("/api/tenants/registry/{tenant_id}/status", post_status, methods=["POST"]),
    Route("/api/tenants/audit", read_audit, methods=["GET"]),
]
