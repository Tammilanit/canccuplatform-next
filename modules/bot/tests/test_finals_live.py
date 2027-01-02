"""The word "live", from who is in the Finals teams' rooms (#1731): a match is live while at
least two of its teams have at least two people each in their rooms, in the internal read as
`live` per open match, from counts only; and the personal match message names the team's room
with a link."""

from __future__ import annotations

import json

import pytest
from conftest import Env
from finals_calls_world import discord_of
from finals_voice_world import TENANT, Voice, voice_world
from finals_world import played
from test_finals_reader import internal

from lanstage_bot import finals_calls


@pytest.fixture
async def w(env: Env) -> Voice:
    found = await voice_world(env)
    await found.step(played("eight", 0))  # round 1: match 1 is Teams 1-4, match 2 Teams 5-8
    found.clock.move(minutes=1)
    await found.calls.step()  # the match messages, which waited for the rooms
    return found


async def test_one_team_in_voice_or_one_person_from_each_is_not_live(w: Voice) -> None:
    assert await w.live() == {"1": False, "2": False}
    await w.join(1, 3)
    assert await w.live() == {"1": False, "2": False}
    await w.leave(1)
    for team in (1, 2, 3, 4):
        await w.join(team, 1)
    assert await w.live() == {"1": False, "2": False}


async def test_two_and_two_is_live_until_they_leave(w: Voice) -> None:
    await w.join(5, 2)
    await w.join(7, 2)
    assert await w.live() == {"1": False, "2": True}
    await w.leave(7, 1)
    assert await w.live() == {"1": False, "2": False}
    await w.join(7, 1)
    assert await w.live() == {"1": False, "2": True}
    await w.leave(5)
    await w.leave(7)
    assert await w.live() == {"1": False, "2": False}


async def test_the_read_holds_counts_only_never_who(w: Voice) -> None:
    await w.join(5, 2)
    await w.join(7, 2)
    r = await w.live()
    assert r["2"] is True
    text = (await internal(w.env)).text
    assert discord_of(5, 0) not in text
    assert all(c not in text for c in w.rooms().values())


async def test_a_decided_match_has_no_live(w: Voice) -> None:
    await w.join(1, 2)
    await w.join(2, 2)
    await w.step(played("eight", 1))
    assert await w.live() == {"2": False}


async def test_the_match_message_names_the_teams_room_with_a_link(w: Voice) -> None:
    ready = [e["data"] for e in w.env.events(TENANT) if e["type"] == "bot.finals.match_ready"]
    assert len(ready) == 8
    room = w.rooms()["Finals · Team 1"]
    mine = next(d for d in ready if d["team"]["id"] == "1")
    assert mine["room"] == {
        "name": "Finals · Team 1",
        "link": f"https://discord.com/channels/{w.guild.id}/{room}",
    }
    _, body = finals_calls.words(mine, "en")
    link = f"https://discord.com/channels/{w.guild.id}/{room}"
    assert body.endswith(f"Your voice room: Finals · Team 1 {link}")
    _, fi = finals_calls.words(mine, "fi")
    assert "Puhekanavasi: Finals · Team 1 https://discord.com/" in fi
    # The bot's own message to a player without an account here says the same.
    [dm] = w.env.discord.dms(discord_of(1, 1))
    assert dm["embeds"][0]["description"].endswith(f"/{w.guild.id}/{room}")


async def test_a_message_waits_for_its_room_a_little(env: Env) -> None:
    """Rooms are made at their own tick, after the read that drew the teams."""
    w = await voice_world(env)
    await w.calls.step(played("eight", 0))
    assert w.calls.notified() == []
    await w.tick()
    w.clock.move(minutes=1)
    await w.calls.step()
    ready = [e["data"] for e in env.events(TENANT) if e["type"] == "bot.finals.match_ready"]
    assert len(ready) == 8 and all(d["room"] is not None for d in ready)


async def test_without_the_category_the_message_goes_at_once_without_a_room(env: Env) -> None:
    w = await voice_world(env, bound=False)
    await w.calls.step(played("eight", 0))
    ready = [e["data"] for e in env.events(TENANT) if e["type"] == "bot.finals.match_ready"]
    assert len(ready) == 8 and all(d["room"] is None for d in ready)
    _, body = finals_calls.words(ready[0], "en")
    assert body.endswith("The lobby code: /finals in Discord.")
    assert "room" not in json.dumps(body)
