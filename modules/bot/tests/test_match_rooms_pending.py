"""A match room is recorded as pending before Discord makes it (#1431, the #1274 pattern): a room
Discord made whose row was then not stored is never deleted inline. The retry finds it and
stores it, so no second room is made for the run and key; a retry that never comes leaves it to
the backstop, which removes it once."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import timedelta
from typing import Any

import pytest
from conftest import NOW, SHARED_ID, Env
from match_world import RUN, TENANT, World, match_world

from lanstage_bot.match_rooms import rooms_of
from lanstage_bot.rest import RestError

LOBBY_ROOM = [{"room_key": "lobby", "name": "Demo Game lobby", "team_id": None}]


@pytest.fixture
async def world(env: Env) -> World:
    return await match_world(env)


def store_fails_once(w: World, monkeypatch: pytest.MonkeyPatch) -> None:
    """The first store of a made room fails, after Discord made the room."""
    db = w.env.deps.db
    real, stores = db.tenant, [0]

    class Hiccup:
        def __init__(self, conn: Any) -> None:
            self.conn = conn

        def __getattr__(self, name: str) -> Any:
            return getattr(self.conn, name)

        async def execute(self, sql: str, *args: Any) -> Any:
            if sql.startswith("UPDATE bot_match_rooms SET channel_id"):
                stores[0] += 1
                if stores[0] == 1:
                    raise RuntimeError("connection reset")
            return await self.conn.execute(sql, *args)

    @asynccontextmanager
    async def tenant(tenant_id: str | None = None) -> AsyncIterator[Any]:
        async with real(tenant_id) as conn:
            yield Hiccup(conn)

    monkeypatch.setattr(db, "tenant", tenant)


def discord_calls(w: World, monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, str]]:
    rest = w.client.rest
    real, calls = rest.request, []

    async def counted(method: str, path: str, **kw: Any) -> Any:
        calls.append((method, path))
        return await real(method, path, **kw)

    monkeypatch.setattr(rest, "request", counted)
    return calls


def made(calls: list[tuple[str, str]]) -> int:
    return sum(1 for m, p in calls if m == "POST" and p.startswith("/guilds/"))


async def rows(w: World) -> int:
    return len(await w.env.fetch(TENANT, "SELECT 1 FROM bot_match_rooms"))


def deleted(calls: list[tuple[str, str]]) -> list[str]:
    return [p.split("/")[2] for m, p in calls if m == "DELETE" and p.startswith("/channels/")]


async def test_a_room_whose_row_is_not_stored_stays_and_is_taken_on_the_retry(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    w = world
    fake = w.env.discord
    # Another run's room of the same name, and a room the crew made by hand: neither is taken.
    other = fake.add_channel(w.guild.id, "Demo Game lobby", type=2, parent_id=w.category)
    await w.env.sql(
        TENANT,
        "INSERT INTO bot_match_rooms (run_id, room_key, channel_id, name, made_at)"
        " VALUES ('run_other', 'lobby', $1, 'Demo Game lobby', now())",
        other,
    )
    by_hand = fake.add_channel(w.guild.id, "Crew lobby", type=2, parent_id=w.category)
    store_fails_once(w, monkeypatch)
    calls = discord_calls(w, monkeypatch)
    event = await w.send_failing("rooms_requested", "rq_hiccup", rooms=LOBBY_ROOM)
    ours = [c for c in w.guild.channels if c not in (other, by_hand)]
    room = next(c for c in ours if w.guild.channels[c].get("parent_id") == w.category)
    # Nothing undone inline: the room stays in the guild, recorded as pending for the retry.
    assert deleted(calls) == []
    assert await rooms_of(w.env.deps, TENANT, RUN) == {}
    await w.again(event)  # the bus retries the same envelope
    assert made(calls) == 1
    assert deleted(calls) == []
    assert await rooms_of(w.env.deps, TENANT, RUN) == {
        "lobby": {
            "room_key": "lobby",
            "channel_id": room,
            "name": "Demo Game lobby",
            "team_id": None,
        }
    }
    [answer] = w.answers("voice_channels.created")
    assert [c["channel_id"] for c in answer["channels"]] == [room]
    assert len(w.env.discord.messages[w.tournaments]) == 1  # the lobby's line, once
    assert other in w.guild.channels and by_hand in w.guild.channels


async def test_a_room_the_crew_made_by_hand_before_the_request_is_never_taken(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Same name, same category, held by no row: Discord made it before the room's row was
    recorded, so it is not the bot's. The retry makes the run's own room, and the backstop
    leaves the crew's alone."""
    w = world
    fake = w.env.discord
    fake.ids_at(NOW - timedelta(hours=1))
    by_hand = fake.add_channel(w.guild.id, "Demo Game lobby", type=2, parent_id=w.category)
    fake.ids_at(NOW)
    store_fails_once(w, monkeypatch)
    calls = discord_calls(w, monkeypatch)
    event = await w.send_failing("rooms_requested", "rq_by_hand", rooms=LOBBY_ROOM)
    await w.again(event)
    room = (await rooms_of(w.env.deps, TENANT, RUN))["lobby"]["channel_id"]
    assert room != by_hand
    w.later(3 * 60 + 31)
    await w.voice.backstop(SHARED_ID)
    assert by_hand in w.guild.channels
    assert by_hand not in deleted(calls)


async def test_the_backstop_leaves_a_crew_room_of_a_pending_name_made_before_it(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    w = world
    fake = w.env.discord
    fake.ids_at(NOW - timedelta(minutes=5))
    by_hand = fake.add_channel(w.guild.id, "Demo Game lobby", type=2, parent_id=w.category)
    fake.ids_at(NOW)
    rest = w.client.rest
    real = rest.request

    async def down(method: str, path: str, **kw: Any) -> Any:
        if method == "POST" and path.endswith("/channels"):
            raise RuntimeError("Discord 502")
        return await real(method, path, **kw)

    monkeypatch.setattr(rest, "request", down)
    await w.send_failing("rooms_requested", "rq_by_hand_lost", rooms=LOBBY_ROOM)
    w.later(3 * 60 + 31)
    await w.voice.backstop(SHARED_ID)
    assert by_hand in w.guild.channels
    assert await rows(w) == 0
    assert w.answers("voice_channels.removed") == []


async def test_the_backstop_removes_a_pending_room_whose_retry_never_came(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    w = world
    store_fails_once(w, monkeypatch)
    calls = discord_calls(w, monkeypatch)
    await w.send_failing("rooms_requested", "rq_lost", rooms=LOBBY_ROOM)
    room = w.rooms()["Demo Game lobby"]
    w.later(3 * 60 + 31)
    await w.voice.backstop(SHARED_ID)
    assert room not in w.guild.channels
    assert deleted(calls) == [room]
    assert await rows(w) == 0
    [removed] = w.answers("voice_channels.removed")
    assert removed == {
        "ref": {"module": "matches", "id": RUN},
        "channel_ids": [room],
        "reason": "backstop",
    }
    # Once: the next tick has nothing left to remove.
    await w.voice.backstop(SHARED_ID)
    assert deleted(calls) == [room]
    assert len(w.answers("voice_channels.removed")) == 1


async def test_the_backstop_forgets_a_pending_room_discord_never_made(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    w = world
    rest = w.client.rest
    real = rest.request

    async def down(method: str, path: str, **kw: Any) -> Any:
        if method == "POST" and path.endswith("/channels"):
            raise RuntimeError("Discord 502")
        return await real(method, path, **kw)

    monkeypatch.setattr(rest, "request", down)
    await w.send_failing("rooms_requested", "rq_never", rooms=LOBBY_ROOM)
    assert w.rooms() == {}
    assert await rows(w) == 1
    w.later(3 * 60 + 31)
    await w.voice.backstop(SHARED_ID)
    assert await rows(w) == 0
    assert w.answers("voice_channels.removed") == []


async def test_the_backstop_announces_its_stored_rooms_when_the_pending_search_fails(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The stored rooms are deleted before the pending ones are looked for: a failed look must
    not lose their answer or leave the lobby's line on a deleted room."""
    w = world
    await w.send("rooms_requested", "rq_lobby", rooms=LOBBY_ROOM)
    room = w.rooms()["Demo Game lobby"]
    rest = w.client.rest
    real = rest.request
    channel_list = [True]

    async def flaky(method: str, path: str, **kw: Any) -> Any:
        if method == "POST" and path.endswith("/channels"):
            raise RuntimeError("Discord 502")
        if method == "GET" and path.endswith("/channels") and channel_list[0]:
            raise RestError(502, "bad_gateway")
        return await real(method, path, **kw)

    monkeypatch.setattr(rest, "request", flaky)
    team = [{"room_key": "team_a", "name": "Team A", "team_id": "t_a"}]
    await w.send_failing("rooms_requested", "rq_team", rooms=team)
    w.later(3 * 60 + 31)
    await w.voice.backstop(SHARED_ID)
    assert room not in w.guild.channels
    [removed] = w.answers("voice_channels.removed")
    assert removed["channel_ids"] == [room]
    [line] = w.env.discord.messages[w.tournaments]
    assert line["content"] == "**Demo Game lobby**: lobby closed."
    assert await rows(w) == 1  # the pending row waits for the next tick
    channel_list[0] = False
    await w.voice.backstop(SHARED_ID)
    assert await rows(w) == 0
    assert len(w.answers("voice_channels.removed")) == 1


async def test_a_name_discord_trims_is_found_again_on_the_retry(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A link stripped off the end leaves a trailing space, which Discord trims off the name."""
    w = world
    store_fails_once(w, monkeypatch)
    calls = discord_calls(w, monkeypatch)
    team = [{"room_key": "team_a", "name": "Team a https://x.example", "team_id": "t_a"}]
    event = await w.send_failing("rooms_requested", "rq_trim", rooms=team)
    await w.again(event)
    assert made(calls) == 1
    [room] = (await rooms_of(w.env.deps, TENANT, RUN)).values()
    assert room["name"] == "Team a" and w.rooms() == {"Team a": room["channel_id"]}


async def repick(w: World) -> str:
    """The crew picks another match_voice category."""
    moved = w.env.discord.add_channel(w.guild.id, "Match voice 2", type=4)
    await w.env.sql(
        TENANT, "UPDATE bot_purposes SET target_id = $1 WHERE purpose = 'match_voice'", moved
    )
    return moved


async def test_a_pending_room_is_found_in_its_category_after_a_repick(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    w = world
    store_fails_once(w, monkeypatch)
    calls = discord_calls(w, monkeypatch)
    event = await w.send_failing("rooms_requested", "rq_repick", rooms=LOBBY_ROOM)
    room = w.rooms()["Demo Game lobby"]
    await repick(w)
    await w.again(event)
    assert made(calls) == 1
    assert (await rooms_of(w.env.deps, TENANT, RUN))["lobby"]["channel_id"] == room


async def test_the_backstop_removes_a_pending_room_after_a_repick(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    w = world
    store_fails_once(w, monkeypatch)
    await w.send_failing("rooms_requested", "rq_repick_lost", rooms=LOBBY_ROOM)
    room = w.rooms()["Demo Game lobby"]
    await repick(w)
    w.later(3 * 60 + 31)
    await w.voice.backstop(SHARED_ID)
    assert room not in w.guild.channels and await rows(w) == 0
