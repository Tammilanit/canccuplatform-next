"""The Finals teams' voice rooms (#1731; contracts/bot.md, Finals voice): one room per team once
the teams are drawn, in the `finals_voice` category, made by the bot's own tick; a team that can
play no more loses its room once it has been empty for 5 minutes, and every room goes at the end,
or 24 hours after the season's last news even with people in it."""

from __future__ import annotations

import pytest
from conftest import Env
from finals_voice_world import TENANT, Voice, teams, voice_world
from finals_world import played, signup

from lanstage_bot import match_rooms

EMPTY = 5


@pytest.fixture
async def w(env: Env) -> Voice:
    return await voice_world(env)


async def settle(w: Voice) -> None:
    """Two ticks 5 minutes apart: a room empty at the first goes at the second."""
    await w.tick()
    w.clock.move(minutes=EMPTY)
    await w.tick()


async def test_a_whole_eight_season_has_a_room_per_team_still_playing(w: Voice) -> None:
    await w.step(signup(12))
    assert w.names() == set()  # sign-up: no teams yet
    # Each stage of `eight` (finals_build.py) and the teams that can still play after it.
    stages = [
        (0, range(1, 9)),
        (1, range(1, 9)),  # 1 to the semi-final, 2 to 4 play round 2
        (2, range(1, 9)),
        (3, [1, 2, 4, 5, 7, 8]),  # round 2's first match: only its winner goes on
        (4, [1, 2, 5, 7]),
        (5, [1, 7]),  # the semi-final places two in the final
        (6, [1, 7]),  # the final is a best of three: one game decides nothing
    ]
    made: dict[str, str] = {}
    for games, still in stages:
        await w.step(played("eight", games))
        await settle(w)
        assert w.names() == teams(*still), games
        made |= w.rooms()
    # No room was made twice: each team's room is the same one all along.
    assert len(made) == 8
    assert all(w.rooms()[n] == made[n] for n in w.rooms())
    await w.step(played("eight", 7))  # the champions: the season is finished
    await settle(w)
    assert w.names() == set()
    assert await w.env.fetch(TENANT, "SELECT 1 FROM bot_match_rooms") == []


async def test_a_series_keeps_its_teams_rooms_until_it_is_decided(w: Voice) -> None:
    """The final's first game is decided and the app has not made the second yet: both
    finalists still play."""
    raw = played("eight", 6)
    raw["matches"] = [m for m in raw["matches"] if m["id"] != 7]
    await w.step(raw)
    await settle(w)
    assert w.names() == teams(1, 7)


async def test_the_rooms_come_when_the_draw_is_read_late(w: Voice) -> None:
    """The reader learns of the draw late: the rooms still come while the season is played."""
    await w.calls.step(played("eight", 3))
    await w.tick()
    assert w.names() == teams(1, 2, 4, 5, 7, 8)


async def test_a_season_first_seen_over_gets_no_rooms(w: Voice) -> None:
    await w.step(played("eight", 7))
    assert w.names() == set()
    await w.step(played("eight", 2, state="cancelled"))
    assert w.names() == set()


async def test_a_team_out_loses_its_room_only_once_it_is_empty(w: Voice) -> None:
    await w.step(played("eight", 0))
    await w.join(3, 1)
    await w.step(played("eight", 3))  # Team 3 is out
    await settle(w)
    assert "Finals · Team 3" in w.names()  # someone is still in it
    await w.leave(3)
    await w.tick()
    w.clock.move(minutes=EMPTY - 1)
    await w.tick()
    assert "Finals · Team 3" in w.names()  # empty for 4 minutes only
    w.clock.move(minutes=1)
    await w.tick()
    assert w.names() == teams(1, 2, 4, 5, 7, 8)


async def test_an_undone_result_brings_back_the_room_of_a_team_that_plays_again(w: Voice) -> None:
    await w.step(played("eight", 3))
    await settle(w)
    assert "Finals · Team 6" not in w.names()
    await w.step(played("eight", 2))  # the game master undid round 2's first result
    assert w.names() == teams(*range(1, 9))


async def test_cancelled_while_people_are_in_the_rooms_go_as_they_empty(w: Voice) -> None:
    await w.step(played("eight", 1))
    await w.join(1, 2)
    await w.step(played("eight", 1, state="cancelled"))
    await settle(w)
    assert w.names() == teams(1)
    await w.leave(1)
    await settle(w)
    assert w.names() == set()
    assert await w.env.fetch(TENANT, "SELECT 1 FROM bot_match_rooms") == []


async def test_the_backstop_is_24_hours_after_the_seasons_last_news(w: Voice) -> None:
    """Not the tournament's 3 h 15 min: a mini tourney can last days. People in a room do not
    hold it past the backstop."""
    await w.step(played("eight", 5))
    await w.join(1, 3)
    w.clock.move(hours=20)
    await w.step(played("eight", 5))  # no news: the semi-final's result was the last
    await match_voice_backstop(w)
    assert w.names() == teams(1, 7)
    await w.step(played("eight", 7))  # the final's result: news, at hour 20
    w.clock.move(hours=23)
    await w.tick()
    assert w.names() == teams(1)  # Team 7's room went empty; Team 1 is still in theirs
    w.clock.move(hours=1)
    await w.tick()
    assert w.names() == set()


async def test_the_backstop_holds_while_the_season_stays_active_until_newer_news(
    w: Voice,
) -> None:
    """A day without a result, or an app gone silent: the backstop ends the rooms once, and
    they are not made again every minute while the stored view still says `active`."""
    await w.step(played("eight", 5))
    w.clock.move(hours=24)
    await w.step(played("eight", 5))  # still active; no news since the semi-final's result
    assert w.names() == set()
    for _ in range(3):
        w.clock.move(minutes=1)
        await w.tick()
        assert w.names() == set()
    await w.step(played("eight", 6))  # the final's first game: news, so the rooms come back
    assert w.names() == teams(1, 7)


async def test_a_room_kept_again_restarts_its_five_minutes_empty(w: Voice) -> None:
    """Out and empty, undone, out again: the room waits 5 minutes from the second time."""
    await w.step(played("eight", 0))
    await w.step(played("eight", 3))  # Team 3 is out; its room is seen empty
    w.clock.move(minutes=2)
    await w.step(played("eight", 2))  # undone: Team 3 plays again
    w.clock.move(minutes=10)
    await w.step(played("eight", 3))  # out again
    assert "Finals · Team 3" in w.names()
    w.clock.move(minutes=EMPTY - 1)
    await w.tick()
    assert "Finals · Team 3" in w.names()
    w.clock.move(minutes=1)
    await w.tick()
    assert "Finals · Team 3" not in w.names()


async def match_voice_backstop(w: Voice) -> None:
    """The tournament's backstop never takes a Finals room."""
    assert await match_rooms.overdue(w.env.deps, TENANT, w.clock.at) == []


async def test_nothing_is_made_while_the_switch_is_off_or_without_the_category(
    env: Env,
) -> None:
    w = await voice_world(env, bound=False)
    await w.step(played("eight", 0))
    assert w.names() == set()
    assert w.calls.notified(), "the match messages still go"
    await env.sql(
        TENANT,
        "INSERT INTO bot_purposes (purpose, target_id, updated_at) VALUES ($1, $2, now())",
        "finals_voice",
        w.category,
    )
    w.calls.w.settings.values["finals_command"] = False
    await w.step(played("eight", 0))
    assert w.names() == set()
    w.calls.w.settings.values["finals_command"] = True
    await w.tick()
    assert len(w.names()) == 8


async def test_a_room_deleted_by_hand_is_made_again_while_its_team_plays(w: Voice) -> None:
    await w.step(played("eight", 0))
    old = w.rooms()["Finals · Team 4"]
    del w.guild.channels[old]
    await w.tick()
    new = w.rooms()["Finals · Team 4"]
    assert new != old
    assert len(w.names()) == 8


async def test_a_room_of_the_same_name_the_crew_made_is_never_taken(w: Voice) -> None:
    await w.step(signup(12))
    theirs = w.env.discord.add_channel(w.guild.id, "Finals · Team 2", type=2, parent_id=w.category)
    await w.step(played("eight", 0))
    ours = [c for c in w.guild.channels.values() if c["name"] == "Finals · Team 2"]
    assert len(ours) == 2
    await w.step(played("eight", 7))
    await settle(w)
    assert list(w.rooms().values()) == [theirs]
