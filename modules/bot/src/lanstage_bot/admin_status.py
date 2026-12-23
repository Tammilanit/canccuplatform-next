"""`GET /internal/bot/status` (contracts/bot.md, The event's connection; #745): admin's read for
the Discord bot row of its Modules card, whether the bot is on the event's server and connected.
`client` is null on a platform with no shared bot."""

from __future__ import annotations

from lanstage_kit import KitError, tenant_scope
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import store
from .access import deps
from .connection import view
from .presence_paths import screen_event


async def get_status(request: Request) -> Response:
    ctx = await screen_event(request, module="admin")
    d = deps(request)
    tenant = ctx["tenant_id"]
    with tenant_scope(tenant):
        async with d.db.tenant(tenant) as conn:
            try:
                found = await view(d, conn)
            except KitError:  # discord_not_configured
                bound = await store.binding(conn) is not None
                return JSONResponse({"client": None, "guild_bound": bound})
    bound = found["guild"] is not None
    return JSONResponse({"client": found["client"]["status"], "guild_bound": bound})


ROUTES = [Route("/internal/bot/status", get_status, methods=["GET"])]
