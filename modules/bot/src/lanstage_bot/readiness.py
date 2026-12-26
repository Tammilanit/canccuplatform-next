"""`GET /internal/bot/readiness` (contracts/bot.md, Admin's readiness read; #1599): what admin's
"Before the doors open" asks of the bot. It is in the event's Discord (a server bound and its
client connected), and it can post where it is bound, as the setup check last found it. The read
never asks Discord itself: the control center must not wait on it, so a setup never checked says
so and leads to the check."""

from __future__ import annotations

import json
from typing import Any

from lanstage_kit import KitError, tenant_scope
from lanstage_kit.readiness import Fix, ReadinessCheck, only_admin, readiness_body
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import store
from .access import EVENT_ADMIN_SEAM, deps
from .connection import view
from .guild import check_key
from .presence_paths import screen_event

CONNECTED = frozenset({"ready", "rate_limited"})
POSTING = frozenset({"purpose", "permission"})
READ = "bot.connection.read"


def _in_discord(ready: bool) -> ReadinessCheck:
    return ReadinessCheck(
        id="bot.discord",
        name="Discord",
        severity="serious",
        ready=ready,
        text="The bot is not in your Discord",
        why="Match rooms and crew alerts need it.",
        read_right=READ,
        # Binding a server is the event-admin role's (contracts/bot.md, Who).
        fix=Fix("/bot/", "Connect the bot", EVENT_ADMIN_SEAM),
    )


def _channels(kept: str | None) -> ReadinessCheck:
    if kept is None:
        ready, text, why = False, "The bot's channels are not checked yet", ""
        label = "Run the check"
    else:
        rows = [
            r
            for f in json.loads(kept).get("features", [])
            for r in f.get("rows", [])
            if r.get("need") in POSTING and not r.get("ok")
        ]
        n = len(rows)
        ready, label = not rows, "Fix the channels"
        text = f"The bot can't post in {'one channel' if n == 1 else f'{n} channels'}"
        why = next((str(r["fix"]) for r in rows if r.get("fix")), "")
    return ReadinessCheck(
        id="bot.channels",
        name="bot's channels",
        severity="serious",
        ready=ready,
        text=text,
        why=why or "Announcements and the food calls go out there.",
        read_right=READ,
        fix=Fix("/bot/check", label, READ),
    )


async def readiness(request: Request) -> Response:
    only_admin(request.state.service)
    ctx = await screen_event(request, module="admin")
    d = deps(request)
    tenant = ctx["tenant_id"]
    with tenant_scope(tenant):
        async with d.db.tenant(tenant) as conn:
            binding: Any = await store.binding(conn)
            try:
                client = (await view(d, conn))["client"]["status"]
            except KitError:  # discord_not_configured: no shared bot, nothing connects
                client = None
    if binding is None or client not in CONNECTED:
        return JSONResponse(readiness_body([_in_discord(False)]))
    kept = await d.keys.get(check_key(tenant, binding["guild_id"]))
    return JSONResponse(readiness_body([_in_discord(True), _channels(kept)]))


ROUTES = [Route("/internal/bot/readiness", readiness, methods=["GET"])]
