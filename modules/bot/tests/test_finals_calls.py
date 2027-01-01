"""The personal message when a Finals match is ready (#1733; contracts/bot.md, Finals match
messages): one message per person and match, through Notify for a person with an account here
and by the bot's own Discord message for the others; a series once, for its first game."""

from __future__ import annotations

import logging
import re

import pytest
from conftest import Env
from finals_calls_world import READY, calls_world, discord_of, played, start, swapped, user_of
from test_finals_reader import internal

R1M1, R1M2 = "Your match is ready: Round 1, match 1", "Your match is ready: Round 1, match 2"
R2M1, R2M2 = "Your match is ready: Round 2, match 1", "Your match is ready: Round 2, match 2"
SEMI, FINAL = "Your match is ready: Semifinal, match 1", "Your match is ready: Final (Best of 3)"
# A whole `eight` season as built (finals_build.py), by team: every player of a team gets the
# same messages, the first through Notify, the other two by Discord message.
EIGHT = {
    1: [R1M1, SEMI, FINAL],
    2: [R1M1, R2M1, SEMI],
    3: [R1M1, R2M1],
    4: [R1M1, R2M2],
    5: [R1M2, SEMI],
    6: [R1M2, R2M1],
    7: [R1M2, R2M2, SEMI, FINAL],
    8: [R1M2, R2M2],
}


async def test_a_whole_eight_season_tells_each_player_each_match_once(env: Env) -> None:
    c = await calls_world(env)
    for games in range(8):  # every game's result, then the champions
        raw = played("eight", games)
        await c.step(raw)
        await c.step(raw)  # a second read of the same answer tells nothing again
    expected = {f"P{team}{letter}": titles for team, titles in EIGHT.items() for letter in "abc"}
    assert c.titles(played("eight", 0)) == expected
    # The first player of each team has an account: Notify took theirs, the bot sent no DM.
    assert c.dms(1, 0) == [] and len(c.dms(1, 1)) == 3
    assert {u for u, _ in c.notified()} == {user_of(t, 0) for t in range(1, 9)}


async def test_the_message_names_the_team_its_players_and_whom_it_plays(env: Env) -> None:
    c = await calls_world(env)
    await c.step(start())
    [dm] = c.dms(1, 1)
    embed = dm["embeds"][0]
    assert embed["title"] == R1M1
    assert embed["description"] == (
        "You are in Team 1: P1a, P1b, P1c. Against Team 2, Team 3, Team 4."
        " The lobby code: /finals in Discord."
    )
    assert dm["components"] == []  # no link, no button: the code is on /finals
    [event] = [e["data"] for e in env.events("ev-a") if e["type"] == READY][:1]
    assert event["user_id"] == user_of(1, 0)
    assert event["team"] == {"id": "1", "name": "Team 1"}
    assert event["players"] == "P1a, P1b, P1c" and event["against"] == "Team 2, Team 3, Team 4"
    assert event["round"] == {"round": 1, "name": "Round 1", "format": "cashout"}
    assert event["match"] == {"id": "1", "number": 1}


async def test_in_the_events_language_without_an_account(env: Env) -> None:
    c = await calls_world(env)
    env.deps.event_settings.values["language"] = "fi"
    await c.step(start())
    embed = c.dms(1, 1)[0]["embeds"][0]
    assert embed["title"] == "Ottelusi on valmis: Round 1, ottelu 1"
    assert embed["description"].startswith("Olet joukkueessa Team 1: P1a, P1b, P1c.")


async def test_a_restart_and_a_second_container_send_nothing_twice(env: Env) -> None:
    c = await calls_world(env)
    c.w.app.players = None
    await c.step(start())  # the app has no players read yet: nothing to tell
    c.w.app.players = [
        {"discord_user_id": discord_of(1, 1), "name": "P1b", "team_id": "1"},
        {"discord_user_id": discord_of(5, 1), "name": "P5b", "team_id": "5"},
    ]
    c.clock.move(minutes=11)
    await c.w.step()  # asked again: this read writes the two messages and sends them
    await c.w.step()
    # Another container reads and sends too: the told keys hold.
    await c.w.step()
    assert len(c.dms(1, 1)) == 1 and len(c.dms(5, 1)) == 1


async def test_two_players_swapped_after_the_start_get_their_new_match_once(env: Env) -> None:
    c = await calls_world(env)
    raw = start()
    await c.step(raw)
    assert [d["embeds"][0]["title"] for d in c.dms(1, 1)] == [R1M1]
    assert [d["embeds"][0]["title"] for d in c.dms(5, 2)] == [R1M2]
    raw = swapped(start(), (1, 1), (5, 2))  # P1b to team 5 (match 2), P5c to team 1 (match 1)
    await c.step(raw)
    await c.step(raw)
    assert [d["embeds"][0]["title"] for d in c.dms(1, 1)] == [R1M1, R1M2]
    assert [d["embeds"][0]["title"] for d in c.dms(5, 2)] == [R1M2, R1M1]
    assert "Team 5: P5a, P5b, P1b" in c.dms(1, 1)[1]["embeds"][0]["description"]
    # Nobody else heard anything new.
    assert len(c.dms(2, 1)) == 1 and len(c.notified()) == 8


async def test_a_swap_before_the_message_went_sends_only_the_new_match(env: Env) -> None:
    c = await calls_world(env)
    c.agenda.quiet(c.clock.at, c.clock.at.replace(hour=23))
    await c.step(start())  # held by quiet hours
    await c.step(swapped(start(), (1, 1), (5, 2)))
    c.agenda.items_ = []
    c.clock.move(minutes=1)  # a held message is tried again a minute later
    await c.w.step()
    assert [d["embeds"][0]["title"] for d in c.dms(1, 1)] == [R1M2]
    assert [d["embeds"][0]["title"] for d in c.dms(5, 2)] == [R1M1]


async def test_a_held_player_swapped_out_and_back_in_still_gets_their_match(env: Env) -> None:
    c = await calls_world(env)
    c.agenda.quiet(c.clock.at, c.clock.at.replace(hour=23))
    await c.step(start())  # held by quiet hours
    await c.step(swapped(start(), (1, 1), (5, 2)))  # P1b out of match 1 ...
    await c.step(start())  # ... and back in before anything went
    c.agenda.items_ = []
    c.clock.move(minutes=1)
    await c.w.step()
    assert [d["embeds"][0]["title"] for d in c.dms(1, 1)] == [R1M1]
    assert [d["embeds"][0]["title"] for d in c.dms(5, 2)] == [R1M2]


async def test_a_row_keeps_only_the_told_key_and_its_state(env: Env) -> None:
    c = await calls_world(env)
    c.agenda.quiet(c.clock.at, c.clock.at.replace(hour=23))
    await c.step(start())  # pending
    async with env.db.tenant("ev-a") as conn:
        pending = await conn.fetchrow("SELECT * FROM bot_finals_calls LIMIT 1")
    c.agenda.items_ = []
    c.clock.move(minutes=1)
    await c.w.step()  # told
    async with env.db.tenant("ev-a") as conn:
        done = await conn.fetchrow("SELECT * FROM bot_finals_calls WHERE done_at IS NOT NULL")
    state = {"created_at", "due_at", "claimed_until", "done_at", "outcome"}
    key = {"tenant_id", "season_id", "match_id", "discord_user_id"}
    assert set(pending.keys()) == set(done.keys()) == key | state  # no team, no name


async def test_closed_dms_cause_no_retry_storm_and_the_others_get_theirs(env: Env) -> None:
    c = await calls_world(env)
    guild = next(iter(env.discord.guilds))
    closed = discord_of(1, 1)
    del env.discord.guilds[guild].members[closed]  # Discord answers 50007 for them
    await c.step(start())
    for _ in range(5):
        c.clock.move(minutes=2)
        await c.w.step()
    assert c.dms(1, 1) == []
    assert len(c.dms(1, 2)) == 1 and len(c.dms(8, 2)) == 1
    async with env.db.tenant("ev-a") as conn:
        outcome = await conn.fetchval(
            "SELECT outcome FROM bot_finals_calls WHERE discord_user_id = $1", closed
        )
    assert outcome == "refused"  # settled at the first refusal, never asked again


async def test_a_series_tells_its_first_game_only(env: Env) -> None:
    c = await calls_world(env)
    for games in range(6):  # `four`'s second round is a series of three
        await c.step(played("four", games))
    titles = c.titles(played("four", 0))
    assert titles["P2b"] == [
        "Your match is ready: Cashout, match 1",
        "Your match is ready: Quick Cash Series",
    ]
    assert titles["P3b"] == [
        "Your match is ready: Cashout, match 1",
        "Your match is ready: Quick Cash Series",
        "Your match is ready: Final",
    ]


async def test_no_discord_id_in_a_log_line_an_event_or_the_internal_read(
    env: Env, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    c = await calls_world(env)
    guild = next(iter(env.discord.guilds))
    del env.discord.guilds[guild].members[discord_of(2, 1)]
    env.users.down = True  # the tenants module away: logged, and tried later
    await c.step(start())
    env.users.down = False
    c.clock.move(minutes=2)
    await c.step(played("eight", 1))
    read = await internal(env)
    snowflake = re.compile(r"\b2000000000000000\d{3}\b")
    assert c.dms(5, 1) and not snowflake.search(caplog.text)  # match 2 is still open
    assert not snowflake.search(str(env.events("ev-a")))
    assert read.status_code == 200 and not snowflake.search(read.text)
