"""Notify's part of For you (#1557, D18 B): `GET /api/notify/me/summary`, the person's followed
run-of-show items still to come, as the cards of contracts/README.md (Your own things). Now draws
the same cards without the round trip.

The items are read from the agenda as the person reads it (hub.HubReader.agenda_schedule), so a
follow of an item they may no longer see shows nothing; the follows are the `schedule` topic's.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from urllib.parse import quote

from lanstage_kit import KitError, NotSignedIn, i18n
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import follows
from .access import client_ip, is_member, session_of, tenant_of
from .deps import deps
from .engine import parse_time
from .language import say, speak, use
from .schedule_views import passed, running

TOPIC = "schedule"
LIMIT = 3
"""A glance, not the list: the Schedule's Followed filter has them all."""


def _card(item: dict[str, Any], now: datetime) -> dict[str, Any]:
    late = item.get("delay_minutes") or 0
    parts = [
        say("now.card_on" if running(item, now) else "schedule.followed_one"),
        str(item.get("location") or ""),
        f"+{late} min" if isinstance(late, int) and late > 0 else "",
    ]
    item_id = str(item["id"])
    return {
        "key": f"item:{item_id}",
        "at": item["starts_at"],
        "title": str(item.get("title") or ""),
        "text": " · ".join(p for p in parts if p),
        "url": f"/notify/schedule/{quote(item_id, safe='')}",
    }


async def cards(request: Request, user_id: str) -> list[dict[str, Any]]:
    d = deps(request)
    async with d.db.tenant() as conn:
        ids = await follows.followed(conn, user_id, TOPIC)
    if not ids or d.hub is None:
        return []
    read = await d.hub.agenda_schedule(
        request.headers.get("host", ""), request.headers.get("cookie"), client_ip(request)
    )
    if read["state"] != "ok":
        return []
    now = d.now()
    ahead = [
        i
        for i in read["items"]
        if str(i.get("id")) in ids
        and i.get("status") == "scheduled"
        and parse_time(i.get("starts_at")) is not None
        and not passed(i, now)
    ]
    ahead.sort(key=lambda i: parse_time(i["starts_at"]) or datetime.min.replace(tzinfo=UTC))
    return [_card(i, now) for i in ahead[:LIMIT]]


async def get_summary(request: Request) -> Response:
    tenant_of(request)
    session = await session_of(request)
    if session is None:
        raise NotSignedIn("sign in first")
    if not is_member(session.user_id):
        raise KitError("only members have their own things", status=403, code="not_a_member")
    # The hub asks in the language it speaks to the person (`lang`); without it, their own.
    asked = i18n.choice_of(request.query_params.get("lang"))
    if asked is None:
        await speak(request, session)
    else:
        use(asked)
    return JSONResponse({"cards": await cards(request, session.user_id)})


ROUTES = [Route("/api/notify/me/summary", get_summary, methods=["GET"])]
