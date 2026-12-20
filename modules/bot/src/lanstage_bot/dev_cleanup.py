"""The dev-only test-run cleanup (#1034; contracts/bot.md, Dev only: the test-run cleanup).

The tournament asks the bot to drop a Test Cup's Discord traces: the rooms of its runs still
standing go in Discord, from `bot_match_rooms` and from the live voice state (RoomWatch), as a
release does; the run-of-show posts of agenda's events about its items are forgotten (the
messages already sent stay, kept by design). Rooms are deleted only by the container that holds
the event's Discord client; another one answers 503 `discord_unavailable` and changes nothing, so
the cleanup's rerun finishes it. Only on a dev server and only for the tournament.

#1084: the footage asks of its sessions go too (keyed by the session, footage_pickup.py). The
residue also counts a post of any kind keyed by one of the run's ids, so a kind the delete does
not know shows as not clean.

#1089: the lobby's line in `#tournaments` (`lobby_line`, keyed by run) goes with its room, edited
to "lobby closed" as a release does; the cleanup counts the lines its release closed. A line whose
room row is already gone (a stop between the two deletes) is deleted by key: a rerun cleans it.
A line whose room Discord kept stays with it, for the rerun's release to close."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from lanstage_kit import KitError, ServiceForbidden, TenantResolver, is_tenant_id
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .footage_pickup import ASK
from .match_rooms import LOBBY, LOBBY_LINE

POSTS = (
    "(kind = 'run_of_show' AND key = ANY($1::text[]))"
    f" OR (kind = '{ASK}' AND key = ANY($2::text[]))"
)
ORPHAN_LINES = (
    f"(kind = '{LOBBY_LINE}' AND key = ANY($3::text[]) AND NOT EXISTS"
    f" (SELECT 1 FROM bot_match_rooms r WHERE r.run_id = bot_posts.key AND r.room_key = '{LOBBY}'))"
)
ANY_POST = "key = ANY($3::text[])"
LINES = f"SELECT count(*) FROM bot_posts WHERE kind = '{LOBBY_LINE}' AND key = ANY($1::text[])"


@dataclass
class Scope:
    tenant: str
    runs: list[str]
    agenda_events: list[str]
    sessions: list[str]
    ids: list[str]
    """Every id of the run a post may be keyed by: the residue's second path."""


async def _scope(request: Request) -> Scope:
    if request.state.service != "tournament":
        raise ServiceForbidden(f"module {request.state.service} may not call this")
    body: Any = await request.json()

    def ids(name: str) -> list[str]:
        value = body.get(name) if isinstance(body, dict) else None
        if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
            raise KitError(f"`{name}` is a list of ids", status=400, code="invalid_request")
        return value

    tenant_id = request.query_params.get("tenant_id", "")
    resolver: TenantResolver = request.app.state.tenants
    if not is_tenant_id(tenant_id) or await resolver.by_id(tenant_id) is None:
        raise KitError("event not found", status=404, code="not_found")
    runs, sessions, events = ids("run_ids"), ids("session_ids"), ids("agenda_event_ids")
    every = [*runs, *sessions, *ids("match_ids"), *ids("event_ids"), *events]
    return Scope(tenant_id, runs, events, sessions, every)


async def _left(d: Any, s: Scope) -> dict[str, int]:
    async with d.db.tenant(s.tenant) as conn:
        rooms = await conn.fetchval(
            "SELECT count(*) FROM bot_match_rooms WHERE run_id = ANY($1::text[])", s.runs
        )
        posts = await conn.fetchval(
            f"SELECT count(*) FROM bot_posts WHERE {POSTS} OR {ANY_POST}",
            s.agenda_events,
            s.sessions,
            s.ids,
        )
    counts = {"bot_match_rooms": int(rooms), "bot_posts": int(posts)}
    return {k: n for k, n in counts.items() if n > 0}


async def cleanup(request: Request) -> Response:
    s = await _scope(request)
    d = request.app.state.deps
    removed: dict[str, int] = {}
    async with d.db.tenant(s.tenant) as conn:
        lines = int(await conn.fetchval(LINES, s.runs))
    rooms = await request.app.state.match_voice.release_runs(s.tenant, s.runs)
    if rooms > 0:
        removed["bot_match_rooms"] = rooms
    async with d.db.tenant(s.tenant) as conn:
        closed = lines - int(await conn.fetchval(LINES, s.runs))
        posts = closed + len(
            await conn.fetch(
                f"DELETE FROM bot_posts WHERE {POSTS} OR {ORPHAN_LINES} RETURNING 1",
                s.agenda_events,
                s.sessions,
                s.runs,
            )
        )
    if posts > 0:
        removed["bot_posts"] = posts
    return JSONResponse({"removed": removed})


async def residue(request: Request) -> Response:
    s = await _scope(request)
    return JSONResponse({"left": await _left(request.app.state.deps, s)})


ROUTES = [
    Route("/internal/bot/dev/cleanup", cleanup, methods=["POST"]),
    Route("/internal/bot/dev/residue", residue, methods=["POST"]),
]
