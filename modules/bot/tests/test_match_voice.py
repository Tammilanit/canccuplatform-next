"""The bot's tournament side (#129; contracts/bot.md, Match voice): a bracket session's two
rounds against the fake Discord, as the matches module's buttons ask for them
(contracts/matches.md, The Discord work). The bot only does what a request says; each answer
names its request in `ref`."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import pytest
from conftest import SHARED_ID, Env
from match_world import RUN, TENANT, World, match_world

from lanstage_bot.match_rooms import rooms_of

REF = {"module": "matches"}


@pytest.fixture
async def world(env: Env) -> World:
    return await match_world(env)


def lobby(channel: str | None) -> dict[str, str | None]:
    return {"room_key": "lobby", "channel_id": channel}


def where(person: dict[str, Any], team: str | None, key: str, channel: str, name: str) -> Any:
    """An answer's entry: the Person, with the team and the room the request gave them, so the
    one who tells them where to go (Notify's trigger, #948) has it."""
    room = {"room_key": key, "channel_id": channel, "name": name}
    return {**person, "team": team, "room": room}


async def open_lobby(w: World) -> str:
    rooms = [{"room_key": "lobby", "name": "Demo Game lobby", "team_id": None}]
    await w.send("rooms_requested", "rq_lobby", rooms=rooms)
    return w.rooms()["Demo Game lobby"]


async def announce(w: World, match: str, teams: dict[str, list[int]], *, made: bool) -> None:
    """Announce: the teams' rooms where missing, then each player to theirs, urgently."""
    n = next(w.ids)
    if not made:
        rooms = [{"room_key": f"team:{t}", "name": f"Team {t}", "team_id": t} for t in teams]
        await w.send("rooms_requested", f"rq_rooms_{n}", match, rooms=rooms)
    have = w.rooms()
    moves = [
        {
            "person": w.person(p),
            "team": f"Team {t}",
            "to": {"room_key": f"team:{t}", "channel_id": have.get(f"Team {t}") if made else None},
        }
        for t, people in teams.items()
        for p in people
    ]
    await w.send("moves_requested", f"rq_moves_{n}", match, urgent=True, moves=moves)


async def test_the_lobby_opens_in_match_voice_with_a_ping_in_tournaments(world: World) -> None:
    room = await open_lobby(world)
    channel = world.guild.channels[room]
    assert (channel["type"], channel["parent_id"]) == (2, world.category)
    [created] = world.answers("voice_channels.created")
    assert created == {
        "ref": {**REF, "id": "rq_lobby"},
        "channels": [{"channel_id": room, "name": "Demo Game lobby", "team_id": None}],
    }
    [ping] = world.env.discord.messages[world.tournaments]
    assert f"<#{room}>" in str(ping) and ping["allowed_mentions"] == {"parse": []}


async def test_the_lobby_line_says_lobby_closed_once_its_room_is_gone(world: World) -> None:
    """A deleted room's mention would read "#unknown" in `#tournaments` (#1089)."""
    w = world
    room = await open_lobby(w)
    await w.send("rooms_released", "rq_end", reason="cancelled", channel_ids=[room])
    [line] = w.env.discord.messages[w.tournaments]
    assert line["content"] == "**Demo Game lobby**: lobby closed."


async def test_a_bracket_sessions_two_rounds(world: World) -> None:
    w = world
    room = await open_lobby(w)
    everyone = [{"person": w.person(n), "to": lobby(room)} for n in range(8)]
    await w.send("moves_requested", "rq_to_lobby", urgent=False, moves=everyone)
    [moved] = w.answers("voice_members.moved")
    assert moved["ref"] == {**REF, "id": "rq_to_lobby"}
    assert [p["discord_user_id"] for p in moved["moved"]] == w.players[:7]
    assert moved["not_in_voice"] == [where(w.person(7), None, "lobby", room, "Demo Game lobby")]
    assert moved["not_moved"] == []
    assert all(w.guild.voice[p] == room for p in w.players[:7])

    await w.gateway()
    w.later(4)
    channels = [{**lobby(room), "team_id": None}]
    await w.send("roster_requested", "rq_roster_lobby", kind="lobby", channels=channels)
    [roster] = w.answers("voice_roster.captured")
    assert roster["ref"] == {**REF, "id": "rq_roster_lobby"}
    [seen] = roster["channels"]
    assert (seen["channel_id"], seen["team_id"]) == (room, None)
    assert sorted(m["discord_user_id"] for m in seen["members"]) == sorted(w.players[:7])
    assert {m["dwell_seconds"] for m in seen["members"]} == {240}
    assert all(m["name"].startswith("Player ") for m in seen["members"])

    # Round 1: two matches announced side by side; Player 7 is still not in voice.
    await announce(w, "m1", {"red": [0, 1], "blue": [2, 3]}, made=False)
    await announce(w, "m2", {"green": [4, 5], "gold": [6, 7]}, made=False)
    rooms = w.rooms()
    assert set(rooms) == {"Demo Game lobby", "Team red", "Team blue", "Team green", "Team gold"}
    assert w.guild.voice[w.players[0]] == rooms["Team red"]
    assert w.guild.voice[w.players[6]] == rooms["Team gold"]
    *_, m2 = w.answers("voice_members.moved")
    gold = rooms["Team gold"]
    assert m2["not_in_voice"] == [where(w.person(7), "Team gold", "team:gold", gold, "Team gold")]
    assert m2["moved"][0] == where(w.person(4), "Team green", "team:green", rooms["Team green"],
                                   "Team green")  # fmt: skip
    # The urgent message is Notify's (#948): the bot sends no DM of its own.
    assert w.env.discord.dms(w.players[7]) == []

    await w.gateway()
    w.later(10)
    teams = [
        {"room_key": f"team:{t}", "channel_id": rooms[f"Team {t}"], "team_id": t}
        for t in ("red", "blue", "green", "gold")
    ]
    await w.send("roster_requested", "rq_lock", kind="lock", channels=teams)
    lock = w.answers("voice_roster.captured")[-1]
    by_team = {c["team_id"]: c["members"] for c in lock["channels"]}
    assert [m["discord_user_id"] for m in by_team["gold"]] == [w.players[6]]
    assert by_team["red"][0]["dwell_seconds"] == 600

    # The knob's message again is Notify's too; then Player 7 joins on their own.
    again = [{"person": w.person(7), "team": "Team gold", "to": teams[3]}]
    await w.send("messages_requested", "rq_again", messages=again)
    assert w.env.discord.dms(w.players[7]) == []
    assert list(w.env.discord.messages) == [w.tournaments]  # only the lobby's line
    w.env.discord.join_voice(w.guild.id, w.players[7], rooms["Team gold"])

    # Round 2: the final, in the rooms already made.
    await announce(w, "m3", {"red": [0, 1], "gold": [6, 7]}, made=True)
    final = w.answers("voice_members.moved")[-1]
    assert len(final["moved"]) == 4 and final["not_in_voice"] == []
    assert len(w.answers("voice_channels.created")) == 3  # the lobby and round 1's two

    ids = list(rooms.values())
    await w.send("rooms_released", "rq_release", reason="finished", channel_ids=ids)
    assert w.rooms() == {} and w.guild.voice == {}  # a deleted room drops its people
    [removed] = w.answers("voice_channels.removed")
    assert removed == {
        "ref": {**REF, "id": "rq_release"},
        "channel_ids": ids,
        "reason": "finished",
    }
    assert await w.env.fetch(TENANT, "SELECT 1 FROM bot_match_rooms") == []


async def test_a_move_whose_room_is_not_made_yet_uses_the_room_of_its_key(world: World) -> None:
    w = world
    await w.send(
        "rooms_requested", "rq_r", rooms=[{"room_key": "team:t1", "name": "Ducks", "team_id": "t1"}]
    )
    move = [
        {"person": w.person(0), "team": "Ducks", "to": {"room_key": "team:t1", "channel_id": None}}
    ]
    await w.send("moves_requested", "rq_m", urgent=True, moves=move)
    assert w.guild.voice[w.players[0]] == w.rooms()["Ducks"]


async def test_delivered_twice_or_asked_again_makes_one_room_and_one_answer(world: World) -> None:
    w = world
    rooms = [{"room_key": "team:t1", "name": "Ducks", "team_id": "t1"}]
    event = await w.send("rooms_requested", "rq_r", rooms=rooms)
    await w.again(event)  # the same envelope again: nothing happens twice
    await w.send("rooms_requested", "rq_r", rooms=rooms)  # "ask the bot again": a new envelope
    assert list(w.rooms()) == ["Ducks"]
    answers = w.answers("voice_channels.created")
    assert len(answers) == 2 and answers[0]["channels"] == answers[1]["channels"]

    move = [
        {"person": w.person(7), "team": "Ducks", "to": {"room_key": "team:t1", "channel_id": None}}
    ]
    moved = await w.send("moves_requested", "rq_m", urgent=True, moves=move)
    await w.again(moved)
    assert len(w.answers("voice_members.moved")) == 1


async def test_a_person_without_a_discord_id_is_looked_up_or_not_moved(world: World) -> None:
    w = world
    room = await open_lobby(w)
    w.env.users.discord_ids["u_0"] = w.players[0]
    anon = {"user_id": "u_9", "discord_user_id": None, "name": "Nobody"}
    moves = [
        {"person": {**w.person(0), "discord_user_id": None}, "to": lobby(room)},
        {"person": anon, "to": lobby(room)},
    ]
    await w.send("moves_requested", "rq_m", urgent=True, moves=moves)
    [answer] = w.answers("voice_members.moved")
    assert [p["name"] for p in answer["moved"]] == ["Player 0"]
    assert answer["not_in_voice"] == [where(anon, None, "lobby", room, "Demo Game lobby")]


async def test_the_backstop_removes_rooms_nobody_released(world: World) -> None:
    w = world
    room = await open_lobby(w)
    w.later(3 * 60)
    await w.voice.backstop(SHARED_ID)
    assert room in w.guild.channels  # 3 h after the lobby (T-15): not yet
    w.later(31)
    await w.voice.backstop(SHARED_ID)
    assert room not in w.guild.channels
    [removed] = w.answers("voice_channels.removed")
    assert removed == {
        "ref": {"module": "matches", "id": RUN},
        "channel_ids": [room],
        "reason": "backstop",
    }


async def test_a_room_already_gone_still_counts_as_removed(world: World) -> None:
    w = world
    room = await open_lobby(w)
    del w.guild.channels[room]  # someone deleted it by hand
    await w.send("rooms_released", "rq_x", reason="cancelled", channel_ids=[room])
    [removed] = w.answers("voice_channels.removed")
    assert removed["channel_ids"] == [room] and removed["reason"] == "cancelled"


async def test_the_bot_down_or_elsewhere_does_nothing_and_the_manual_path_stays(
    world: World,
) -> None:
    w = world
    w.client.state = "reconnecting"
    await open_lobby_without_answer(w)
    w.client.state = "ready"
    w.held.clear()  # another container holds the client: it does the work
    await open_lobby_without_answer(w)
    assert w.env.discord.requests == []


async def test_with_the_tournament_off_no_room_is_made_but_one_still_goes(world: World) -> None:
    w = world
    room = await open_lobby(w)
    w.env.contexts[TENANT]["flags"] = {}
    await open_lobby_without_answer(w, "rq_off")
    await w.send("rooms_released", "rq_rel", reason="cancelled", channel_ids=[room])
    assert w.rooms() == {}


async def open_lobby_without_answer(w: World, request: str = "rq_down") -> None:
    before = len(w.answers("voice_channels.created"))
    rooms = [{"room_key": "lobby", "name": "Other lobby", "team_id": None}]
    await w.send("rooms_requested", request, rooms=rooms)
    assert "Other lobby" not in w.rooms()
    assert len(w.answers("voice_channels.created")) == before


async def test_a_request_that_fails_halfway_is_retried_with_its_rooms_watched(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    w = world
    rest = w.client.rest
    real, posts = rest.request, [0]

    async def flaky(method: str, path: str, **kw: Any) -> Any:
        if method == "POST" and path.endswith("/channels"):
            posts[0] += 1
            if posts[0] == 3:  # the lobby, team A, then team B's POST fails once
                raise RuntimeError("Discord 502")
        return await real(method, path, **kw)

    monkeypatch.setattr(rest, "request", flaky)
    rooms = [
        {"room_key": "lobby", "name": "Demo Game lobby", "team_id": None},
        {"room_key": "team:a", "name": "Team a", "team_id": "a"},
        {"room_key": "team:b", "name": "Team b", "team_id": "b"},
    ]
    event = await w.send_failing("rooms_requested", "rq_two", rooms=rooms)
    await w.again(event)  # the bus retries the same envelope
    made = w.rooms()
    assert set(made) == {"Demo Game lobby", "Team a", "Team b"}
    assert len(w.env.discord.messages[w.tournaments]) == 1  # the lobby's line, once
    move = [
        {"person": w.person(0), "team": "Team a", "to": {"room_key": "team:a", "channel_id": None}}
    ]
    await w.send("moves_requested", "rq_m", urgent=True, moves=move)
    await w.gateway()
    assert await w.watch.members(TENANT, made["Team a"]) != []


async def test_a_room_whose_row_is_not_stored_is_deleted_and_made_once_on_the_retry(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    w = world
    db = w.env.deps.db
    real, inserts = db.tenant, [0]

    class Hiccup:
        """A connection whose first `bot_match_rooms` insert fails, after Discord made the room."""

        def __init__(self, conn: Any) -> None:
            self.conn = conn

        def __getattr__(self, name: str) -> Any:
            return getattr(self.conn, name)

        async def execute(self, sql: str, *args: Any) -> Any:
            if sql.startswith("INSERT INTO bot_match_rooms"):
                inserts[0] += 1
                if inserts[0] == 1:
                    raise RuntimeError("connection reset")
            return await self.conn.execute(sql, *args)

    @asynccontextmanager
    async def tenant(tenant_id: str | None = None) -> AsyncIterator[Any]:
        async with real(tenant_id) as conn:
            yield Hiccup(conn)

    monkeypatch.setattr(db, "tenant", tenant)
    rooms = [{"room_key": "lobby", "name": "Demo Game lobby", "team_id": None}]
    event = await w.send_failing("rooms_requested", "rq_hiccup", rooms=rooms)
    assert w.rooms() == {}  # the room Discord made is gone again, not left untracked
    await w.again(event)  # the bus retries the same envelope
    assert list(w.rooms()) == ["Demo Game lobby"]
    assert await rooms_of(w.env.deps, TENANT, RUN) == {
        "lobby": {
            "room_key": "lobby",
            "channel_id": w.rooms()["Demo Game lobby"],
            "name": "Demo Game lobby",
            "team_id": None,
        }
    }


async def test_a_handover_away_and_back_reloads_the_rooms_it_missed(world: World) -> None:
    w = world
    await w.watch.members(TENANT, "x")  # this container loads the event's rooms
    w.watch.forget()  # the client closed: the lease went to another container
    # ...which made a round's room and put a player in it
    channel = w.env.discord.add_channel(w.guild.id, "Team z", type=2, parent_id=w.category)
    await w.env.sql(
        TENANT,
        "INSERT INTO bot_match_rooms (run_id, room_key, channel_id, name, team_id, made_at)"
        " VALUES ($1, 'team:z', $2, 'Team z', 'z', now())",
        "run_cup",
        channel,
    )
    w.env.discord.join_voice(w.guild.id, w.players[0], channel)
    await w.gateway()  # the lease is back: the gateway's snapshot
    assert [u for u, _ in await w.watch.members(TENANT, channel)] == [w.players[0]]
