"""The screens' top games say each game's move since its last place (#1108; contracts/bot.md,
For the screens): `previous_rank` is the rank a game held before its place last changed, kept
until it changes again, so Top games' arrows hold over a 96-hour window instead of an hour."""

from __future__ import annotations

import asyncio
import time
from datetime import timedelta

import pytest
from conftest import Env
from test_stats import HOUR, played
from test_stats_window import internal, settings
from valkey.exceptions import ConnectionError as ValkeyDown
from valkey.exceptions import OutOfMemoryError, ReadOnlyError, ResponseError
from valkey.exceptions import TimeoutError as ValkeyTimeout


def ranks(body: dict[str, object]) -> list[tuple[str, int | None]]:
    games = body["games"]
    assert isinstance(games, list)
    return [(g["name"], g["previous_rank"]) for g in games]


async def read(env: Env) -> list[tuple[str, int | None]]:
    r = await internal(env)
    assert r.status_code == 200
    return ranks(r.json())


async def three(env: Env) -> None:
    """A ahead of B ahead of C, in an hour of the window."""
    settings(env, stats_window_hours=48, stats_since="2026-11-26T00:00:00Z")
    at = HOUR - timedelta(hours=3)
    await played(env, at, "Game A", "1", 300)
    await played(env, at, "Game B", "2", 200)
    await played(env, at, "Game C", "3", 100)


async def test_the_first_read_holds_every_game_in_its_place(env: Env) -> None:
    # Nothing to compare with yet: no game is new and none moved.
    await three(env)
    assert await read(env) == [("Game A", 1), ("Game B", 2), ("Game C", 3)]


async def test_a_game_that_moved_keeps_its_last_place_until_it_moves_again(env: Env) -> None:
    await three(env)
    await read(env)
    # C passes both: 3 → 1; A and B drop a place each.
    await played(env, HOUR - timedelta(hours=2), "Game C", "3", 500)
    moved = [("Game C", 3), ("Game A", 1), ("Game B", 2)]
    for _ in range(5):  # many list refreshes, no change of place
        assert await read(env) == moved
    # More hours that change no place keep the arrows.
    await played(env, HOUR - timedelta(hours=1), "Game C", "3", 10)
    assert await read(env) == moved
    # A passes C: C's last place is now 1, A's is 2; B never moved since.
    await played(env, HOUR - timedelta(hours=1), "Game A", "1", 400)
    assert await read(env) == [("Game A", 2), ("Game C", 1), ("Game B", 2)]


async def test_a_game_new_to_the_list_has_no_last_place(env: Env) -> None:
    await three(env)
    await read(env)
    await played(env, HOUR - timedelta(hours=2), "Game D", "4", 50)
    expected = [("Game A", 1), ("Game B", 2), ("Game C", 3), ("Game D", None)]
    assert await read(env) == expected
    assert await read(env) == expected


OUTAGES = [ValkeyDown("valkey is down"), ValkeyTimeout("valkey timed out")]


@pytest.mark.parametrize("error", OUTAGES)
async def test_a_valkey_outage_on_the_read_holds_every_game_in_its_place(
    env: Env, caplog: pytest.LogCaptureFixture, error: Exception
) -> None:
    # Top games answers from Postgres when the kept places cannot be read (#1140): every game
    # holds its own place, not the place kept before the outage.
    await three(env)
    await read(env)
    await played(env, HOUR - timedelta(hours=2), "Game C", "3", 500)

    async def broken(*_: object) -> None:
        raise error

    env.keys.hash_read = broken  # type: ignore[assignment]
    caplog.clear()
    assert await read(env) == [("Game C", 1), ("Game A", 2), ("Game B", 3)]
    assert caplog.text.count("last places of ev-a") == 1


@pytest.mark.parametrize("error", OUTAGES)
async def test_a_valkey_outage_on_the_write_still_answers_the_places_read(
    env: Env, error: Exception
) -> None:
    await three(env)
    await read(env)
    await played(env, HOUR - timedelta(hours=2), "Game C", "3", 500)

    async def broken(*_: object) -> None:
        raise error

    env.keys.hash_write = broken  # type: ignore[assignment]
    assert await read(env) == [("Game C", 3), ("Game A", 1), ("Game B", 2)]


# A store that is up but refuses writes: MISCONF after a failed save, OOM, a replica after failover.
REFUSALS = [
    ResponseError("MISCONF errors writing to disk"),
    OutOfMemoryError("OOM command not allowed"),
    ReadOnlyError("READONLY You can't write against a read only replica."),
]


@pytest.mark.parametrize("error", REFUSALS)
async def test_a_store_that_refuses_writes_still_answers_the_places_read(
    env: Env, error: Exception
) -> None:
    await three(env)
    await read(env)
    await played(env, HOUR - timedelta(hours=2), "Game C", "3", 500)

    async def refused(*_: object) -> None:
        raise error

    env.keys.hash_write = refused  # type: ignore[assignment]
    assert await read(env) == [("Game C", 3), ("Game A", 1), ("Game B", 2)]


# Screen gives up on the bot after 1.5 s (modules/screen/src/compose/sources.ts, READ_TIMEOUT_MS):
# a hung store must cost the arrows well before then, not the list.
SCREEN_GIVES_UP_S = 1.5


async def hung(*_: object) -> None:
    await asyncio.sleep(30)


async def test_a_hung_store_on_the_read_answers_before_screen_gives_up(env: Env) -> None:
    await three(env)
    await read(env)
    await played(env, HOUR - timedelta(hours=2), "Game C", "3", 500)
    env.keys.hash_read = hung  # type: ignore[assignment]
    started = time.monotonic()
    assert await read(env) == [("Game C", 1), ("Game A", 2), ("Game B", 3)]
    assert time.monotonic() - started < SCREEN_GIVES_UP_S


async def test_a_hung_store_on_the_write_answers_before_screen_gives_up(env: Env) -> None:
    await three(env)
    await read(env)
    await played(env, HOUR - timedelta(hours=2), "Game C", "3", 500)
    env.keys.hash_write = hung  # type: ignore[assignment]
    started = time.monotonic()
    assert await read(env) == [("Game C", 3), ("Game A", 1), ("Game B", 2)]
    assert time.monotonic() - started < SCREEN_GIVES_UP_S
