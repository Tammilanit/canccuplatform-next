"""The event's statistics (contracts/bot.md, Counts; D7, #917):

- `GET /api/bot/stats?hours=`: the hourly series and the top games by player-hours over the last
  `hours` hours (the event's `stats_window_hours` by default, at most a week). Counts only, so a
  member of the event reads it, and a guest as the info-page mode allows (contracts/tenants.md,
  Info pages): Screen's `stats` widget follows that mode, and this is the same data.
- `GET /internal/bot/stats/games?tenant_id=`: the same top games for the screens' `top_games`,
  with the minutes never named, the reset and the oldest count kept, which Screen's peaks and
  graphs follow too, and the last week by the hour for the activity graphs (hourly.py).
- `GET /internal/bot/games/played?tenant_id=`: player-minutes per listed game from the reset on,
  the window aside, for the games module's order (contracts/games.md, The order; D4 A).
- `POST` and `DELETE /api/bot/stats/since`: "Start the statistics from now" and its undo, the
  event admin's, kept as the bot's setting `stats_since` in admin's settings (play_time.py)."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from lanstage_kit import AdminError, KitError, NotSignedIn, check_info_access, tenant_scope
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .access import client_ip, deps, event_admin, is_member, tenant_of
from .catalogue import game_id_of
from .counts import iso
from .deps import Deps
from .hourly import hourly
from .play_time import (
    EVER,
    MAX_WINDOW_HOURS,
    Window,
    hours_of,
    played,
    played_since,
    top_games,
    window,
)
from .presence_paths import screen_event


def _hours(request: Request, default: int) -> int:
    raw = request.query_params.get("hours")
    if raw is None:
        return default
    # isdigit() alone takes digits such as "²" that int() refuses.
    if not (raw.isascii() and raw.isdigit()) or not 1 <= int(raw) <= MAX_WINDOW_HOURS:
        raise KitError(
            f"hours is a whole number from 1 to {MAX_WINDOW_HOURS}",
            status=400,
            code="invalid_request",
        )
    return int(raw)


def _number(value: Any) -> float | None:
    return None if value is None else round(float(value), 2)


def _said(w: Window) -> dict[str, Any]:
    """What an answer says of the window it counted (#990; contracts/bot.md, Counts). A defaulted
    window (admin did not answer the event's first read, #932) is said as one and claims no reset:
    `since` is left out, as `null` would say the event never reset."""
    if w.defaulted:
        return {"window_defaulted": True}
    return {"since": None if w.since is None else iso(w.since), "window_defaulted": False}


async def _guest_check(request: Request) -> None:
    """403 `info_pages_closed` for a guest the event's info-page mode keeps out (a draft event,
    `sign_in`, or `venue_only` from off the venue), as agenda's `viewer()` does."""
    try:
        session = await deps(request).rights.session(request.headers.get("cookie"))
    except NotSignedIn:
        session = None
    if session is None or not is_member(session):
        check_info_access(tenant_of(request), client_ip=client_ip(request), viewer="guest")


async def get_stats(request: Request) -> Response:
    d = deps(request)
    tenant = tenant_of(request)["tenant_id"]
    await _guest_check(request)
    with tenant_scope(tenant):
        w = await window(d)
    hours = _hours(request, w.hours)
    now = d.now()
    # The series holds whole hours: one the reset cuts through is left out.
    start = w.start(now.replace(minute=0, second=0, microsecond=0), hours)
    async with d.db.tenant(tenant) as conn:
        series = await conn.fetch(
            "SELECT hour, online, online_max, in_voice, messages FROM bot_counts_hour"
            " WHERE hour >= $1 ORDER BY hour",
            start,
        )
    top, _ = await top_games(d, tenant, w, now, hours)
    body = {
        "hours": [
            {
                "hour": iso(h["hour"]),
                "online": _number(h["online"]),
                "online_max": h["online_max"],
                "in_voice": _number(h["in_voice"]),
                "messages": h["messages"],
            }
            for h in series
        ],
        "top_games": top,
        "window_hours": hours,
        **_said(w),
    }
    return JSONResponse(body)


async def screen_games(request: Request) -> Response:
    """The screens' top games over the event's own window (contracts/bot.md, For the screens)."""
    d = deps(request)
    tenant = (await screen_event(request))["tenant_id"]
    with tenant_scope(tenant):
        w = await window(d)
    end = d.now()
    top, others = await top_games(d, tenant, w, end, last_place=True)
    # The screens keep the counts they heard for a day: they count only from the oldest count kept
    # here, so counts deleted with the event's data leave their graphs and peaks too (#918).
    async with d.db.tenant(tenant) as conn:
        first = await conn.fetchval(
            "SELECT least((SELECT min(hour) FROM bot_counts_hour),"
            " (SELECT min(minute) FROM bot_counts_minute))"
        )
    body: dict[str, Any] = {
        **_said(w),
        "window_hours": w.hours,
        "games": top,
        "others_hours": hours_of(others),
        "counts_from": None if first is None else iso(first),
        "hours": await hourly(d, tenant, w, end),
    }
    # The total counts from the reset, which a defaulted window does not know: it would count a
    # trial the organiser reset away, and Screen keeps a mark it reached for good (#973).
    if not w.defaulted:
        body["total_hours"] = hours_of(await played_since(d, tenant, w, end))
    return JSONResponse(body)


async def games_played(request: Request) -> Response:
    """Player-time per game for games' order: every listed game, as the catalogue folds it (a
    merged game's minutes count for the game it went into, an ignored one's nowhere). Before the
    bot holds a catalogue, a detected game by the id its application id fixes. A defaulted window
    knows no reset and says so (#990): its minutes count from the first."""
    d = deps(request)
    tenant = (await screen_event(request, "games"))["tenant_id"]
    with tenant_scope(tenant):
        w = await window(d)
    total = await played(d, tenant, w.since or EVER, d.now())
    games = [
        {"game_id": g["game_id"] or game_id_of(g["application_id"]), "minutes": int(g["minutes"])}
        for g in total.games
    ]
    return JSONResponse({**_said(w), "games": games})


async def write_settings(d: Deps, values: dict[str, Any], actor: str) -> None:
    """Write some of the bot's settings (`stats_since`, the dev DM allowlist); an organiser's
    change to another bot setting meanwhile makes the version stale, and these do not depend on
    it, so it is read again and written once more."""
    for attempt in (1, 2):
        try:
            await d.settings.write(values, actor_user_id=actor)
            return
        except AdminError as exc:
            if exc.code != "version_conflict" or attempt == 2:
                raise
            await d.settings.load()


async def set_since(request: Request) -> Response:
    """Start the statistics from this minute (POST), or count everything again (DELETE)."""
    ctx, session = await event_admin(request)
    d = deps(request)
    since: datetime | None = None
    if request.method == "POST":
        since = d.now().replace(second=0, microsecond=0)
    with tenant_scope(ctx["tenant_id"]):
        await write_settings(
            d, {"stats_since": "" if since is None else iso(since)}, session.user_id
        )
    return JSONResponse({"since": None if since is None else iso(since)})


ROUTES = [
    Route("/api/bot/stats", get_stats, methods=["GET"]),
    Route("/api/bot/stats/since", set_since, methods=["POST", "DELETE"]),
]
INTERNAL = [
    Route("/internal/bot/stats/games", screen_games, methods=["GET"]),
    Route("/internal/bot/games/played", games_played, methods=["GET"]),
]
