"""Admin's typed action Reconnect (#1304, contracts/bot.md, Reconnect): for the crew after a
token fix, or admin's "Reconnect an event's bot" auto-fix. The client backs off by itself (1 s to
5 min); this opens it again now. Admin checks the person's right and audits the action; the bot
only asks its pool (pool.ask_reconnect). The shared client serves every event, so one event's
crew never reconnects it: the superadmin restarts the bot part instead."""

from __future__ import annotations

from lanstage_kit import KitError, tenant_scope
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import store
from .access import deps
from .pool import ask_reconnect
from .presence_paths import screen_event


async def reconnect(request: Request) -> Response:
    ctx = await screen_event(request, module="admin")
    d = deps(request)
    tenant = ctx["tenant_id"]
    with tenant_scope(tenant):
        async with d.db.tenant(tenant) as conn:
            row = await store.connection(conn)
    if row is None or row["mode"] != "own":
        raise KitError(
            "the event runs on the shared bot, which every event shares",
            status=409,
            code="shared_client",
        )
    await ask_reconnect(d.keys, row["application_id"])
    return JSONResponse({"application_id": row["application_id"]}, status_code=202)


ROUTES = [Route("/internal/bot/client/reconnect", reconnect, methods=["POST"])]
