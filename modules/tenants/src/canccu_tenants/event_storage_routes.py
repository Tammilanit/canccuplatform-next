"""The event's own storage paths (plan #949 Q1 B): read, Test connection and save, as the person,
right `tenants.event.write` (the right of the event's main settings). The superadmin's registry
path (registry.py) shares the setting's code in event_storage.py."""

from __future__ import annotations

from typing import Any

from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import audit, core, event_storage
from .caller import tenant_of
from .deps import Deps, deps
from .model import bad_request, body_of

RIGHT = "tenants.event.write"


async def _target_for(
    d: Deps, tid: str, body: dict[str, Any]
) -> tuple[dict[str, Any] | None, Any, set[str]]:
    setting = event_storage.parse_setting(
        {k: v for k, v in body.items() if k != "version"}, event=True
    )
    async with d.db.tenant(tid) as conn:
        current = await event_storage.current_row(conn)
        refused = await event_storage.refused_hosts(conn, d)
    target = None if setting is None else event_storage.with_secret(d, tid, setting, current)
    return setting, target, refused


async def get_target(request: Request) -> Response:
    d = deps(request)
    await d.caller.require(request, RIGHT)
    async with d.db.tenant() as conn:
        row = await event_storage.current_row(conn)
    return JSONResponse(event_storage.read_shape(row))


async def post_test(request: Request) -> Response:
    d, ctx = deps(request), tenant_of(request)
    session = await d.caller.require(request, RIGHT)
    tid = ctx["tenant_id"]
    setting, target, refused = await _target_for(d, tid, await body_of(request))
    if setting is None:
        raise bad_request("only an s3 setting can be tested")
    async with d.db.tenant(tid) as conn:
        actor = await audit.user_actor(conn, session.user_id)
    result = await event_storage.run_test(d, tid, target, "event", actor, refused)
    return JSONResponse(result)


async def put_target(request: Request) -> Response:
    d, ctx = deps(request), tenant_of(request)
    session = await d.caller.require(request, RIGHT)
    tid = ctx["tenant_id"]
    body = await body_of(request)
    setting, target, refused = await _target_for(d, tid, body)
    async with d.db.tenant(tid) as conn:
        actor = await audit.user_actor(conn, session.user_id)
        core.writable(await core.tenant_row(conn, tid))
        event_storage.check_version(body, await event_storage.current_row(conn))
    if target is not None:
        # The test runs outside any transaction: a slow bucket must not hold the row lock.
        result = await event_storage.run_test(d, tid, target, "event", actor, refused)
        if not result["ok"]:
            raise event_storage.StorageTestFailed(result)
    outbox = core.Outbox()
    async with d.db.tenant(tid) as conn:
        core.writable(await core.tenant_row(conn, tid, lock=True))
        # Checked again under the lock: another save may have landed during the test.
        event_storage.check_version(body, await event_storage.current_row(conn))
        await event_storage.save(
            d,
            conn,
            tid,
            setting,
            target,
            set_by="event",
            tested_at=core.now(),
            actor=actor,
            actor_user_id=session.user_id,
            outbox=outbox,
        )
        row = await event_storage.current_row(conn)
    await outbox.publish(d.bus)
    return JSONResponse(event_storage.read_shape(row))


ROUTES = [
    Route("/api/tenants/current/storage/target", get_target, methods=["GET"]),
    Route("/api/tenants/current/storage/target", put_target, methods=["PUT"]),
    Route("/api/tenants/current/storage/target/test", post_test, methods=["POST"]),
]
