"""The `game` topic as the games module registers it (contracts/notify.md; D11, U5, U6, #1263):
a follower among the event's members gets "<game> is hot" when the game surges, also for a game
nobody has played at the event; a guest and another event's people never do; and the push expires
when the surge ends (`expires_on`) or after 30 minutes, so a held one is never sent stale."""

from __future__ import annotations

import json
import re
from datetime import timedelta
from typing import Any

import httpx
import pytest
from conftest import Env
from lanstage_kit import KitError
from test_delivery import statuses
from test_quiet import agenda
from topics import CONTRACT, quiet

from lanstage_notify import delivery, registry

GAME = "g_100000000000000002"
STARTED = {
    "game": {"id": GAME, "name": "Space Pilots", "cover_url": None},
    "players": 6,
    "threshold": 4,
}
ENDED = {"game": {"id": GAME, "name": "Space Pilots"}, "players": 1}


def game_topic() -> dict[str, Any]:
    text = CONTRACT.read_text()
    block = re.search(r"The `game` registration in full.*?```json\n(.*?)```", text, re.S)
    assert block is not None
    value: dict[str, Any] = json.loads(block.group(1))
    return value


async def follow(env: Env, user: str, game: str = GAME, host: str = "a.example.test") -> None:
    async with env.client(host) as c:
        r = await c.put(f"/api/notify/me/follows/game/{game}", headers=env.rights.sign_in(user))
    assert r.is_success, r.text


async def inbox(env: Env, user: str) -> list[dict[str, Any]]:
    async with env.client() as c:
        r = await c.get("/api/notify/inbox", headers=env.rights.sign_in(user))
    notes: list[dict[str, Any]] = r.json()["notifications"]
    return notes


async def member_phone(env: Env, name: str, user: str, host: str = "a.example.test") -> None:
    prefs = {"game": {"personal": True}}
    r = await env.subscribe(name, env.rights.sign_in(user), prefs, host=host)
    assert r.is_success, r.text


async def setup(env: Env) -> None:
    assert (await env.register(game_topic())).status_code == 200
    await follow(env, "u_a")
    await member_phone(env, "a1", "u_a")


def test_notify_takes_the_registration_and_checks_expires_on() -> None:
    reg = registry.validate("game", game_topic())
    assert reg["triggers"][0]["expires_on"]["event"] == "games.surge.ended"
    bad: list[Any] = [
        {"event": "tournament.match.started", "entity_field": "data.game.id"},
        {"event": "games.surge.ended"},
        {"event": "games.surge.ended", "entity_field": ""},
        "games.surge.ended",
    ]
    for spec in bad:
        broken = game_topic()
        broken["triggers"][0]["expires_on"] = spec
        with pytest.raises(KitError):
            registry.validate("game", broken)


def test_expires_on_needs_an_entity_scoped_trigger() -> None:
    reg = {
        "key": "play",
        "owner": "games",
        "title": "Play",
        "parts": {"personal": {"scope": "user", "channels": ["push"], "defaults": {"push": True}}},
        "triggers": [
            {
                "event": "games.session.invited",
                "part": "personal",
                "recipients": {"user_field": "data.user_ids"},
                "title": "x",
                "body": "y",
                "expires_on": {"event": "games.session.ended", "entity_field": "data.id"},
            }
        ],
    }
    with pytest.raises(KitError):
        registry.validate("play", reg)


async def test_a_follower_of_a_game_never_played_here_gets_the_push(env: Env) -> None:
    await setup(env)
    await env.emit("ev-a", "games.surge.started", STARTED, id="s1")
    assert [p["topic"] for p in env.push.to("a1")] == ["game"]
    [note] = await inbox(env, "u_a")
    assert (note["title"], note["body"], note["url"]) == (
        "Space Pilots is hot",
        "6 playing right now. Join them?",
        "/games/g_100000000000000002",
    )
    assert note["expires_at"] == (env.clock[0] + timedelta(minutes=30)).isoformat().replace(
        "+00:00", "Z"
    )


async def test_a_guest_another_events_follower_and_a_non_follower_never_do(env: Env) -> None:
    await setup(env)
    await env.subscribe("guest", preferences={"game": {"personal": True}})
    await member_phone(env, "b1", "u_b")
    await follow(env, "u_c", host="b.example.test")
    await member_phone(env, "c1", "u_c", host="b.example.test")
    await env.emit("ev-a", "games.surge.started", STARTED, id="s1")
    assert len(env.push.to("a1")) == 1
    assert env.push.to("guest") == [] and env.push.to("b1") == [] and env.push.to("c1") == []
    assert await inbox(env, "u_b") == []


async def test_the_surges_end_expires_a_push_held_by_quiet_hours(env: Env) -> None:
    await setup(env)
    await agenda(env, "item.added", 1, 1, item=quiet(end=20))
    await env.emit("ev-a", "games.surge.started", STARTED, id="s1")
    assert env.push.to("a1") == [] and await statuses(env) == ["held"]
    env.clock[0] += timedelta(minutes=5)
    await env.emit("ev-a", "games.surge.ended", ENDED, id="s2")
    assert await inbox(env, "u_a") == []
    env.clock[0] += timedelta(minutes=20)  # quiet hours over, within the 30 minutes
    await delivery.tick(env.deps)
    assert env.push.to("a1") == [] and await statuses(env) == ["skipped"]


async def test_the_end_of_another_games_surge_expires_nothing(env: Env) -> None:
    await setup(env)
    await env.emit("ev-a", "games.surge.started", STARTED, id="s1")
    other = {"game": {"id": "g_100000000000000001", "name": "Racing League"}, "players": 0}
    await env.emit("ev-a", "games.surge.ended", other, id="s2")
    assert [n["title"] for n in await inbox(env, "u_a")] == ["Space Pilots is hot"]


async def test_a_push_held_past_30_minutes_is_not_sent(env: Env) -> None:
    await setup(env)
    await agenda(env, "item.added", 1, 1, item=quiet(end=45))
    await env.emit("ev-a", "games.surge.started", STARTED, id="s1")
    env.clock[0] += timedelta(minutes=46)
    await delivery.tick(env.deps)
    assert env.push.to("a1") == [] and await statuses(env) == ["skipped"]


async def test_the_end_expires_a_custom_topics_notifications_too(env: Env) -> None:
    await setup(env)
    async with env.db.tenant("ev-a") as conn:
        await conn.execute(
            "INSERT INTO notify_notifications (id, topic, part, audience, user_id, title, body,"
            " urgent, channels, source_event_id, created_at, expires_at, based_on, entity_type,"
            " entity_id) VALUES ('n_custom', 'custom_fps', 'personal', 'personal', 'u_a', 't',"
            " 'b', false, '{push}', 's1', $1, $2, 'game', 'game', $3)",
            env.clock[0],
            env.clock[0] + timedelta(minutes=30),
            GAME,
        )
    await env.emit("ev-a", "games.surge.ended", ENDED, id="s2")
    async with env.db.tenant("ev-a") as conn:
        left = await conn.fetchval("SELECT expires_at FROM notify_notifications")
    assert left == env.clock[0]


async def test_the_registration_is_refused_from_another_module(env: Env) -> None:
    r: httpx.Response = await env.register(game_topic(), module="screen")
    assert r.status_code == 403
