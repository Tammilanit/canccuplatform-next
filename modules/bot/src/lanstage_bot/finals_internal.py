"""`GET /internal/bot/finals?tenant_id=` (contracts/bot.md, Finals): the one read of Finals for
the screens and Moments, from what the reader last saw; the app is never called here.

`finals` is `null` while Finals is off (no connection, `finals.enabled` or the bot off, the
event archived, Show Finals off) and once the app has not answered for 10 minutes: Finals then
leaves the screens quietly. Built from the stored public view, so it never holds a lobby code, a
Discord id, the left-out names during sign-up or a link."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from lanstage_kit import KitError, ServiceForbidden
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .access import deps
from .deps import Deps
from .finals_connection import state, stored
from .finals_reader import on
from .finals_settings import screens

CALLERS = {"screen", "moments"}
GONE_AFTER = timedelta(minutes=10)
PLAYED_WITHIN = timedelta(hours=1)


def _iso(value: datetime | None) -> str | None:
    return None if value is None else value.isoformat().replace("+00:00", "Z")


async def finals(d: Deps, ctx: Any) -> dict[str, Any] | None:
    tenant, now = ctx["tenant_id"], d.now()
    if not on(ctx) or await stored(d, tenant) is None:
        return None
    settings = await screens(d, tenant)
    seen = await state(d, tenant)
    if not settings["show"] or seen is None or seen["view"] is None:
        return None
    failing = seen["failing_since"]
    if failing is not None and now - failing >= GONE_AFTER:
        return None
    v = seen["view"]
    last = seen["last_activity_at"]
    played = (
        v["season"]["state"] == "active"
        and v["live_round"] is not None
        and last is not None
        and now - last <= PLAYED_WITHIN
    )
    return {
        **v,
        "being_played": played,
        "last_activity_at": _iso(last),
        "checked_at": _iso(seen["answered_at"]),
        "answering": failing is None,
        "screens": {k: v for k, v in settings.items() if k != "show"},
    }


async def internal_finals(request: Request) -> Response:
    caller = request.state.service
    if caller not in CALLERS:
        raise ServiceForbidden(f"module {caller} may not read this")
    ctx = await request.app.state.tenants.by_id(request.query_params.get("tenant_id", ""))
    if ctx is None:
        raise KitError("no such event", status=404, code="not_found")
    return JSONResponse({"finals": await finals(deps(request), ctx)})


ROUTES = [Route("/internal/bot/finals", internal_finals, methods=["GET"])]
