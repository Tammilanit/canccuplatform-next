"""The test-run cleanup's bot part (#1034; contracts/bot.md, Dev only): the run's rooms go in
Discord and from the voice state, its run-of-show posts are forgotten (the messages stay, kept by
design), and nothing of another run; only on a dev server, only for the tournament."""

from __future__ import annotations

import asyncio
from typing import Any

import httpx
import pytest
from lanstage_kit import Health, ServiceIdentity, TenantResolver
from match_world import RUN, TENANT, World, match_world
from test_match_voice import open_lobby

from lanstage_bot.app import create_app

KEY = b"k" * 32
TOURNAMENT = ServiceIdentity("tournament", KEY)
SCOPE: dict[str, Any] = {
    "run_ids": [RUN],
    "session_ids": ["ts_test"],
    "match_ids": ["tm_test"],
    "event_ids": ["ev_test"],
    "agenda_event_ids": ["ag_test"],
}


def app_of(w: World, dev: bool) -> Any:
    def registry(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith(f"/{TENANT}"):
            return httpx.Response(200, json={"tenant_id": TENANT, "status": "live", "flags": {}})
        return httpx.Response(404, json={"error": {"code": "not_found", "message": "x"}})

    resolver = TenantResolver(
        "http://tenants", http=httpx.AsyncClient(transport=httpx.MockTransport(registry))
    )
    identity = ServiceIdentity("bot", KEY)
    health = Health("bot", "dev", {})
    return create_app(w.env.deps, health, resolver, identity, dev_tools=dev, match_voice=w.voice)


async def post(app: Any, path: str, who: ServiceIdentity = TOURNAMENT) -> Any:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://bot:8080") as c:
        return await c.post(
            f"/internal/bot/dev/{path}",
            params={"tenant_id": TENANT},
            json=SCOPE,
            headers=who.headers("bot"),
        )


async def posts(w: World) -> list[str]:
    async with w.env.deps.db.tenant(TENANT) as conn:
        return [r["key"] for r in await conn.fetch("SELECT key FROM bot_posts ORDER BY key")]


async def test_refused_outside_dev_and_for_other_modules(env: Any) -> None:
    w = await match_world(env)
    assert (await post(app_of(w, False), "cleanup")).status_code == 404
    assert (await post(app_of(w, False), "residue")).status_code == 404
    assert (
        await post(app_of(w, True), "cleanup", ServiceIdentity("screen", KEY))
    ).status_code == 403


async def test_the_runs_rooms_and_posts_go(env: Any) -> None:
    w = await match_world(env)
    room = await open_lobby(w)
    async with w.env.deps.db.tenant(TENANT) as conn:
        for key in ("ag_test", "ag_demo"):
            await conn.execute(
                "INSERT INTO bot_posts (kind, key, channel_id, updated_at)"
                " VALUES ('run_of_show', $1, 'c1', now())",
                key,
            )
    app = app_of(w, True)
    # the run-of-show post and the lobby's line in #tournaments (#1089), closed with its room
    assert (await post(app, "residue")).json() == {"left": {"bot_match_rooms": 1, "bot_posts": 2}}
    r = await post(app, "cleanup")
    assert r.status_code == 200, r.text
    assert r.json() == {"removed": {"bot_match_rooms": 1, "bot_posts": 2}}
    assert w.env.discord.messages[w.tournaments][-1]["content"].endswith(": lobby closed.")
    assert room not in w.guild.channels
    assert await posts(w) == ["ag_demo"]
    assert (await post(app, "residue")).json() == {"left": {}}
    assert (await post(app, "cleanup")).json() == {"removed": {}}


async def test_rooms_left_with_no_discord_here_wait_for_a_rerun(env: Any) -> None:
    w = await match_world(env)
    await open_lobby(w)
    w.held.clear()  # another container holds the event's client
    r = await post(app_of(w, True), "cleanup")
    assert r.status_code == 503 and r.json()["error"]["code"] == "discord_unavailable"
    left = {"bot_match_rooms": 1, "bot_posts": 1}  # the lobby's line goes with its room
    assert (await post(app_of(w, True), "residue")).json()["left"] == left


async def test_a_lobby_line_left_without_its_room_goes_too(env: Any) -> None:
    """#1089: the process stopped after the room row went and before its line was closed."""
    w = await match_world(env)
    async with w.env.deps.db.tenant(TENANT) as conn:
        await conn.execute(
            "INSERT INTO bot_posts (kind, key, channel_id, updated_at)"
            " VALUES ('lobby_line', $1, 'c1', now())",
            RUN,
        )
    app = app_of(w, True)
    assert (await post(app, "residue")).json() == {"left": {"bot_posts": 1}}
    assert (await post(app, "cleanup")).json() == {"removed": {"bot_posts": 1}}
    assert (await post(app, "residue")).json() == {"left": {}}


async def test_a_lobby_line_stays_while_discord_keeps_its_room(env: Any) -> None:
    """Discord refuses the room's delete: the room row stays, and so does its line, so the rerun
    that removes the room edits the line to "lobby closed" (never an "#unknown" mention)."""
    w = await match_world(env)
    room = await open_lobby(w)
    w.env.discord.fail_next(403, path=f"/channels/{room}", method="DELETE")
    app = app_of(w, True)
    assert (await post(app, "cleanup")).json() == {"removed": {}}
    both = {"bot_match_rooms": 1, "bot_posts": 1}
    assert (await post(app, "residue")).json() == {"left": both}
    assert (await post(app, "cleanup")).json() == {"removed": both}
    assert w.env.discord.messages[w.tournaments][-1]["content"].endswith(": lobby closed.")
    assert (await post(app, "residue")).json() == {"left": {}}


async def test_the_sessions_footage_asks_go_and_the_residue_counts_any_kind(env: Any) -> None:
    """#1084: the footage ask is keyed by its session, not an agenda event; and a post of any kind
    keyed by one of the run's ids shows in the residue, so a kind the delete misses is not clean."""
    w = await match_world(env)
    async with w.env.deps.db.tenant(TENANT) as conn:
        for kind, key in (
            ("footage_ask", "ts_test"),
            ("footage_ask", "ts_demo"),
            ("some_new_kind", "tm_test"),
        ):
            await conn.execute(
                "INSERT INTO bot_posts (kind, key, channel_id, updated_at)"
                " VALUES ($1, $2, 'c1', now())",
                kind,
                key,
            )
    app = app_of(w, True)
    r = await post(app, "cleanup")
    assert r.json() == {"removed": {"bot_posts": 1}}
    assert await posts(w) == ["tm_test", "ts_demo"]
    assert (await post(app, "residue")).json() == {"left": {"bot_posts": 1}}


async def test_the_cleanup_tells_the_other_modules_the_rooms_went(env: Any) -> None:
    """#1258: as a release or the backstop does, the cleanup sends `bot.voice_channels.removed`,
    its `ref` naming the run."""
    w = await match_world(env)
    room = await open_lobby(w)
    assert (await post(app_of(w, True), "cleanup")).status_code == 200
    assert w.answers("voice_channels.removed") == [
        {"ref": {"module": "matches", "id": RUN}, "channel_ids": [room], "reason": "cancelled"}
    ]


async def test_the_cleanup_waits_for_the_events_room_lock(env: Any) -> None:
    """#1258: a request or the backstop working on the event's rooms holds its lock; the cleanup
    waits for it instead of deleting the same rooms at once."""
    w = await match_world(env)
    room = await open_lobby(w)
    async with w.voice._lock(TENANT):
        cleanup = asyncio.create_task(w.voice.release_runs(TENANT, [RUN]))
        await asyncio.sleep(0.5)  # time for real database round trips
        assert room in w.guild.channels and not cleanup.done()
    assert await cleanup == 1
    assert room not in w.guild.channels


async def test_the_cleanup_waits_for_a_request_that_has_not_stored_its_room_yet(
    env: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    """#1417: a request holding the lock before it stores its first room counted no room, so the
    cleanup returned at once and the room was made after it. Counting under the lock waits."""
    w = await match_world(env)
    rest = w.client.rest
    real, posting, go = rest.request, asyncio.Event(), asyncio.Event()

    async def slow(method: str, path: str, **kw: Any) -> Any:
        if method == "POST" and path.endswith("/channels"):
            posting.set()
            await go.wait()
        return await real(method, path, **kw)

    monkeypatch.setattr(rest, "request", slow)
    lobby = asyncio.create_task(open_lobby(w))
    await asyncio.wait_for(posting.wait(), 5)
    cleanup = asyncio.create_task(w.voice.release_runs(TENANT, [RUN]))
    await asyncio.sleep(0.5)  # time for real database round trips
    assert not cleanup.done()
    go.set()
    room = await lobby
    assert await cleanup == 1
    assert room not in w.guild.channels
