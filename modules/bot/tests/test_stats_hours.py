"""The screens' hourly series and each game's peak players (#987; contracts/bot.md, For the
screens): the activity graphs over the whole event, games by the hour and the colour of each
hour's most played game, from the same read as the top games."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from conftest import NOW, Env
from test_stats import hour, played
from test_stats_window import internal, minutes, settings

HOUR = NOW.replace(minute=0)


async def series(env: Env) -> list[dict[str, Any]]:
    body = (await internal(env)).json()
    hours: list[dict[str, Any]] = body["hours"]
    return hours


async def test_each_hour_says_its_highest_counts_its_chat_and_its_player_hours(env: Env) -> None:
    at = HOUR - timedelta(hours=2)
    await hour(env, at, 4.5, 12)  # online_max 3, in_voice_max 2 (test_stats.hour)
    await played(env, at, "Rocket Game", "900", 90)
    await played(env, at, "Demo Quest", "700", 30)
    await played(env, at, "Someone's Free Text", None, 60)  # no game: in no hour (#1262)
    assert await series(env) == [
        {
            "hour": "2026-11-27T08:00:00Z",
            "online": 3,
            "in_voice": 2,
            "messages": 12,
            "player_hours": 2.0,
            "top_game": "Rocket Game",
        }
    ]


async def test_the_hour_not_folded_yet_counts_from_its_minutes(env: Env) -> None:
    start = HOUR - timedelta(minutes=20)
    await minutes(env, start, 20, ("Rocket Game", "900", 3), ("Demo Quest", "700", 6))
    for i in range(20):
        await env.sql(
            "ev-a",
            "INSERT INTO bot_counts_minute (minute, online, in_voice, messages)"
            " VALUES ($1, $2, 4, 2)",
            start - timedelta(minutes=30 - i),
            5 + i % 5,
        )
    [now] = await series(env)
    assert now == {
        "hour": "2026-11-27T09:00:00Z",
        "online": 9,
        "in_voice": 4,
        "messages": 40,
        "player_hours": 3.0,
        "top_game": "Demo Quest",
    }


async def test_a_folded_hour_never_counts_its_kept_minutes_again(env: Env) -> None:
    at = HOUR - timedelta(hours=1)
    await hour(env, at, 1.0, 5)
    await played(env, at, "Rocket Game", "900", 60)
    await minutes(env, at, 30, ("Demo Quest", "700", 9))
    [folded] = await series(env)
    assert folded["player_hours"] == 1.0 and folded["top_game"] == "Rocket Game"


async def test_an_hour_of_free_text_only_has_no_top_game_and_no_player_hours(env: Env) -> None:
    at = HOUR - timedelta(hours=1)
    await hour(env, at, 1.0, None)
    await played(env, at, "Someone's Free Text", None, 120)
    [only] = await series(env)
    assert only["top_game"] is None and only["player_hours"] == 0.0
    assert only["messages"] is None


async def test_the_series_holds_the_last_week_from_the_reset_on(env: Env) -> None:
    settings(env, stats_since="2026-11-27T05:30:00Z")
    for back in (6, 5, 4):  # 04:00, 05:00 (the reset cuts through it) and 06:00
        await hour(env, HOUR - timedelta(hours=back), 1.0, 1)
    assert [h["hour"] for h in await series(env)] == ["2026-11-27T06:00:00Z"]
    settings(env)
    await hour(env, HOUR - timedelta(hours=168), 1.0, 1)  # a week and the hour going on: out
    await hour(env, HOUR - timedelta(hours=167), 1.0, 1)
    assert len(await series(env)) == 4


async def test_each_top_game_says_its_most_players_at_once(env: Env) -> None:
    await env.sql(
        "ev-a",
        "INSERT INTO bot_activity_hour (hour, name, application_id, player_minutes,"
        " peak_players) VALUES ($1, 'Rocket Game', '900', 60, 7)",
        HOUR - timedelta(hours=2),
    )
    await minutes(env, HOUR - timedelta(minutes=30), 5, ("Rocket Game", "900", 11))
    body = (await internal(env)).json()
    assert body["games"][0]["peak_players"] == 11
    async with env.client() as c:
        public = (await c.get("/api/bot/stats")).json()
    assert public["top_games"][0]["peak_players"] == 11
