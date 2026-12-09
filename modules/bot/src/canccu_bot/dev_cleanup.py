"""The dev-only test-run cleanup (#1034; contracts/bot.md, Dev only: the test-run cleanup).

The tournament asks the bot to drop a Test Cup's Discord traces: the rooms of its runs still
standing go in Discord, from `bot_match_rooms` and from the live voice state (RoomWatch), as a
release does; the run-of-show posts of agenda's events about its items are forgotten (the
messages already sent stay, kept by design). Rooms are deleted only by the container that holds
the event's Discord client; another one answers 503 `discord_unavailable` and changes nothing, so
the cleanup's rerun finishes it. Only on a dev server and only for the tournament."""

from __future__ import annotations

from typing import Any

from canccu_kit import KitError, ServiceForbidden, TenantResolver, is_tenant_id
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

POSTS = "kind = 'run_of_show' AND key = ANY($1::text[])"


async def _scope(request: Request) -> tuple[str, list[str], list[str]]:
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
    return tenant_id, ids("run_ids"), ids("agenda_event_ids")


async def _left(d: Any, tenant: str, runs: list[str], events: list[str]) -> dict[str, int]:
    async with d.db.tenant(tenant) as conn:
        rooms = await conn.fetchval(
            "SELECT count(*) FROM bot_match_rooms WHERE run_id = ANY($1::text[])", runs
        )
        posts = await conn.fetchval(f"SELECT count(*) FROM bot_posts WHERE {POSTS}", events)
    counts = {"bot_match_rooms": int(rooms), "bot_posts": int(posts)}
    return {k: n for k, n in counts.items() if n > 0}


async def cleanup(request: Request) -> Response:
    tenant, runs, events = await _scope(request)
    d = request.app.state.deps
    removed: dict[str, int] = {}
    rooms = await request.app.state.match_voice.release_runs(tenant, runs)
    if rooms > 0:
        removed["bot_match_rooms"] = rooms
    async with d.db.tenant(tenant) as conn:
        posts = len(await conn.fetch(f"DELETE FROM bot_posts WHERE {POSTS} RETURNING 1", events))
    if posts > 0:
        removed["bot_posts"] = posts
    return JSONResponse({"removed": removed})


async def residue(request: Request) -> Response:
    tenant, runs, events = await _scope(request)
    return JSONResponse({"left": await _left(request.app.state.deps, tenant, runs, events)})


ROUTES = [
    Route("/internal/bot/dev/cleanup", cleanup, methods=["POST"]),
    Route("/internal/bot/dev/residue", residue, methods=["POST"]),
]
