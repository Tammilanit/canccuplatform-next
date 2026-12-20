"""The statistics' window and reset (#917; contracts/bot.md, Counts): player-hours over the last
`stats_window_hours` (96 by default), never from before `stats_since`, the organiser's "Start the
statistics from now"; the games Discord detected named by their own name (#916); the screens'
module read of the top games with their rank an hour earlier."""

from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta
from typing import Any

import pytest
from conftest import NOW, Env
from fakes import FakeSettings
from test_presence_paths import screen
from test_stats import catalogue, hour, played

from lanstage_bot.catalogue import Catalogue
from lanstage_bot.counts import iso
from lanstage_bot.play_time import tally

HOUR = NOW.replace(minute=0)


async def minutes(
    env: Env, start: datetime, count: int, *acts: tuple[str, str | None, int]
) -> None:
    """`count` minute rows from `start`, each with these activities (name, app id, players)."""
    body = json.dumps([{"name": n, "application_id": a, "players": p} for n, a, p in acts])
    for i in range(count):
        await env.sql(
            "ev-a",
            "INSERT INTO bot_counts_minute (minute, activities) VALUES ($1, $2::jsonb)",
            start + timedelta(minutes=i),
            body,
        )


def settings(env: Env, **values: Any) -> FakeSettings:
    kept = FakeSettings(dict(values))
    env.deps.settings = kept
    return kept


async def stats(env: Env, **params: Any) -> dict[str, Any]:
    async with env.client() as c:
        r = await c.get("/api/bot/stats", params=params)
    assert r.status_code == 200, r.text
    body: dict[str, Any] = r.json()
    return body


def hours_of(body: dict[str, Any]) -> dict[str, float]:
    return {g["name"]: g["player_hours"] for g in body["top_games"]}


async def test_the_window_setting_bounds_the_top_games_and_the_series(env: Env) -> None:
    settings(env, stats_window_hours=3)
    await played(env, HOUR - timedelta(hours=2), "Rocket Game", "900", 60)
    await played(env, HOUR - timedelta(hours=5), "Rocket Game", "900", 600)
    await hour(env, HOUR - timedelta(hours=2), 4, 1)
    await hour(env, HOUR - timedelta(hours=5), 4, 1)
    body = await stats(env)
    assert hours_of(body) == {"Rocket Game": 1.0}
    assert [h["hour"] for h in body["hours"]] == ["2026-11-27T08:00:00Z"]
    assert body["window_hours"] == 3


async def test_the_window_is_96_hours_by_default(env: Env) -> None:
    await played(env, HOUR - timedelta(hours=95), "Rocket Game", "900", 60)
    await played(env, HOUR - timedelta(hours=97), "Rocket Game", "900", 600)
    body = await stats(env)
    assert hours_of(body) == {"Rocket Game": 1.0} and body["window_hours"] == 96


async def test_every_players_minutes_add_up(env: Env) -> None:
    """One plays 1 h, another 2 h: 3 h. Minute rows count each minute's players."""
    await minutes(env, HOUR - timedelta(minutes=120), 60, ("Rocket Game", "900", 1))
    await minutes(env, HOUR - timedelta(minutes=60), 60, ("Rocket Game", "900", 2))
    assert hours_of(await stats(env)) == {"Rocket Game": 3.0}


async def test_the_hour_not_folded_yet_counts_from_its_minutes_and_none_twice(env: Env) -> None:
    # 08:00 is folded, and its minute rows are still kept: the hour row alone counts.
    await played(env, HOUR - timedelta(hours=2), "Rocket Game", "900", 60)
    await hour(env, HOUR - timedelta(hours=2), 1, 0)
    await minutes(env, HOUR - timedelta(hours=2), 30, ("Rocket Game", "900", 2))
    # 09:00 is not folded yet: its minutes count.
    await minutes(env, HOUR - timedelta(minutes=30), 30, ("Rocket Game", "900", 2))
    assert hours_of(await stats(env)) == {"Rocket Game": 2.0}


async def test_the_reset_counts_only_from_its_minute(env: Env) -> None:
    since = HOUR - timedelta(minutes=90)  # 08:30
    settings(env, stats_since="2026-11-27T08:30:00Z")
    for back in (3, 2, 1):  # 07:00, 08:00 and 09:00 folded, an hour played in each
        await played(env, HOUR - timedelta(hours=back), "Rocket Game", "900", 60)
        await hour(env, HOUR - timedelta(hours=back), 1, 0)
    # The 08:00 hour's minutes are still kept: its half after the reset counts.
    await minutes(env, since - timedelta(minutes=30), 60, ("Rocket Game", "900", 1))
    body = await stats(env)
    assert hours_of(body) == {"Rocket Game": 1.5}
    assert [h["hour"] for h in body["hours"]] == ["2026-11-27T09:00:00Z"]
    assert body["since"] == "2026-11-27T08:30:00Z"


async def test_an_empty_or_broken_reset_counts_everything(env: Env) -> None:
    await played(env, HOUR - timedelta(hours=1), "Rocket Game", "900", 60)
    for value in ("", "yesterday"):
        settings(env, stats_since=value)
        body = await stats(env)
        assert hours_of(body) == {"Rocket Game": 1.0} and body["since"] is None


async def test_detected_games_are_named_only_while_there_is_no_catalogue(env: Env) -> None:
    at = HOUR - timedelta(hours=1)
    await played(env, at, "Rocket Game", "900", 100)
    await played(env, at, "rocket game ", "900", 20)
    await played(env, at, "Someone's Free Text", None, 600)  # free text is never named
    body = await stats(env)
    assert body["top_games"] == [
        {
            "game_id": None,
            "application_id": "900",
            "name": "Rocket Game",
            "player_hours": 2.0,
            "peak_players": 2,
            "previous_rank": None,
        }
    ]


async def test_with_a_catalogue_an_unknown_application_id_counts_nowhere(env: Env) -> None:
    env.deps.catalogue = catalogue(
        [
            {
                "id": "g9",
                "name": "Hidden Game",
                "status": "hidden",
                "discord": {"application_ids": ["901"], "name_aliases": []},
            }
        ]
    )
    at = HOUR - timedelta(hours=1)
    await played(env, at, "Rocket Game", "900", 100)
    await played(env, at, "Hidden Game", "901", 500)  # a moderator hid it: left out entirely
    body = await stats(env)
    assert body["top_games"] == []
    out = tally(
        [{"name": "Rocket Game", "application_id": "900", "minutes": 100}],
        Catalogue([{"id": "g9", "name": "Hidden Game", "status": "hidden"}]),
    )
    assert out.games == []
    assert (await internal(env)).json()["others_hours"] == 0


async def test_the_rank_an_hour_ago_is_kept(env: Env) -> None:
    # 08:00: A ahead. 09:00 (not folded yet): B plays enough to pass it.
    await played(env, HOUR - timedelta(hours=2), "Game A", "1", 120)
    await played(env, HOUR - timedelta(hours=2), "Game B", "2", 60)
    await hour(env, HOUR - timedelta(hours=2), 1, 0)
    await minutes(env, HOUR - timedelta(hours=1), 60, ("Game B", "2", 2))
    body = await stats(env)
    ranks = [(g["name"], g["previous_rank"]) for g in body["top_games"]]
    assert ranks == [("Game B", 2), ("Game A", 1)]


async def test_at_most_twelve_games(env: Env) -> None:
    for i in range(14):
        await played(env, HOUR - timedelta(hours=1), f"Game {i:02}", str(100 + i), 10 + i)
    names = [g["name"] for g in (await stats(env))["top_games"]]
    assert names == [f"Game {i:02}" for i in range(13, 1, -1)]
    # The two left out (10 and 11 minutes) are among the screens' other games.
    assert (await internal(env)).json()["others_hours"] == 0.35


async def internal(env: Env, tenant: str = "ev-a", module: str = "screen") -> Any:
    async with env.client("bot:8080") as c:
        return await c.get(f"/internal/bot/stats/games?tenant_id={tenant}", headers=screen(module))


async def test_the_screens_read_the_top_games_and_leave_out_what_is_no_game(env: Env) -> None:
    # Free text stored before #1262 counts nowhere: not in others, an hour or the total.
    settings(env, stats_window_hours=48, stats_since="2026-11-27T05:00:00Z")
    await played(env, HOUR - timedelta(hours=1), "Rocket Game", "900", 90)
    await played(env, HOUR - timedelta(hours=1), "Someone's Free Text", None, 30)
    r = await internal(env)
    assert r.status_code == 200
    assert r.json() == {
        "since": "2026-11-27T05:00:00Z",
        "window_hours": 48,
        "window_defaulted": False,
        "games": [
            {
                "game_id": None,
                "application_id": "900",
                "name": "Rocket Game",
                "player_hours": 1.5,
                "peak_players": 2,
                # The first list seen: in its own place (#1108).
                "previous_rank": 1,
            }
        ],
        "others_hours": 0.0,
        "counts_from": None,
        "hours": [
            {
                "hour": "2026-11-27T09:00:00Z",
                "online": None,
                "in_voice": None,
                "messages": None,
                "player_hours": 1.5,
                "top_game": "Rocket Game",
            }
        ],
        "total_hours": 1.5,
    }


async def test_the_screens_read_every_player_hour_from_the_reset_past_the_window(env: Env) -> None:
    """Screen's `hours` milestone counts from the reset on, not over the window (#960)."""
    settings(env, stats_window_hours=2, stats_since="2026-11-27T00:00:00Z")
    await played(env, HOUR - timedelta(hours=12), "Before The Reset", "700", 600)
    await played(env, HOUR - timedelta(hours=6), "Rocket Game", "900", 600)
    await played(env, HOUR - timedelta(hours=1), "Rocket Game", "900", 60)
    await played(env, HOUR - timedelta(hours=1), "Someone's Free Text", None, 30)
    body = (await internal(env)).json()
    assert body["games"][0]["player_hours"] == 1.0 and body["others_hours"] == 0.0
    assert body["total_hours"] == 11.0


async def test_only_the_screen_module_reads_the_top_games(env: Env) -> None:
    r = await internal(env, module="pizza")
    assert r.status_code == 403 and r.json()["error"]["code"] == "service_forbidden"
    r = await internal(env, tenant="ev-nobody")
    assert r.status_code == 404


async def reset(env: Env, method: str, headers: dict[str, str] | None = None) -> Any:
    async with env.client() as c:
        return await c.request(method, "/api/bot/stats/since", headers=headers or env.admin())


async def test_the_event_admin_starts_the_statistics_from_this_minute(env: Env) -> None:
    kept = settings(env)
    env.deps.now = lambda: NOW + timedelta(minutes=7, seconds=31)
    r = await reset(env, "POST")
    assert r.status_code == 200 and r.json() == {"since": "2026-11-27T10:07:00Z"}
    assert kept.writes == [({"stats_since": "2026-11-27T10:07:00Z"}, "u_org")]
    assert (await stats(env))["since"] == "2026-11-27T10:07:00Z"


async def test_the_reset_is_cleared_to_count_everything_again(env: Env) -> None:
    kept = settings(env, stats_since="2026-11-27T08:30:00Z")
    r = await reset(env, "DELETE")
    assert r.status_code == 200 and r.json() == {"since": None}
    assert kept.writes == [({"stats_since": ""}, "u_org")]


async def test_a_change_made_meanwhile_is_read_again_and_the_reset_written(env: Env) -> None:
    kept = settings(env)
    kept.conflicts = 1
    r = await reset(env, "POST")
    assert r.status_code == 200 and kept.loads == 1 and len(kept.writes) == 1


async def test_only_the_event_admin_resets_and_never_an_archived_event(env: Env) -> None:
    kept = settings(env)
    r = await reset(env, "POST", env.reader())
    assert r.status_code == 403 and r.json()["error"]["code"] == "missing_right"
    env.contexts["ev-a"]["status"] = "archived"
    r = await reset(env, "POST")
    assert r.status_code == 409 and r.json()["error"]["code"] == "event_archived"
    assert kept.writes == []


async def test_admin_not_answering_falls_back_to_the_default_window_and_logs_once(
    env: Env, caplog: pytest.LogCaptureFixture
) -> None:
    """#932: the stats and the screens' top games never fail, nor go empty, because admin was
    slow on the event's first read of the bot's settings: 96 hours, never reset."""
    kept = settings(env, stats_window_hours=3, stats_since="2026-11-27T05:00:00Z")
    await internal(env)  # a read that works first, so nothing is left from another test
    kept.down = True
    await played(env, HOUR - timedelta(hours=50), "Rocket Game", "900", 60)
    with caplog.at_level(logging.WARNING, "lanstage_bot.play_time"):
        body = await stats(env)
        r = await internal(env)
    # Said as the default, never as the event's own: no reset, and the flag (#990).
    assert body["window_hours"] == 96 and body["window_defaulted"] is True
    assert "since" not in body
    assert hours_of(body) == {"Rocket Game": 1.0}
    assert r.status_code == 200, r.text
    assert r.json()["window_hours"] == 96 and r.json()["window_defaulted"] is True
    assert "since" not in r.json()
    assert [g["name"] for g in r.json()["games"]] == ["Rocket Game"]
    warned = [rec for rec in caplog.records if rec.levelno == logging.WARNING]
    assert len(warned) == 1 and "ev-a" in warned[0].getMessage()
    # Admin answers again: its settings hold, and a later outage is logged once more.
    kept.down = False
    assert (await stats(env))["window_hours"] == 3
    kept.down = True
    with caplog.at_level(logging.WARNING, "lanstage_bot.play_time"):
        await stats(env)
    assert len([rec for rec in caplog.records if rec.levelno == logging.WARNING]) == 2


async def test_admin_not_answering_leaves_the_screens_total_out(env: Env) -> None:
    """#973: the default window knows no reset, so its total would count a trial the organiser
    reset away, and a milestone Screen marks is kept for good: the screens get no `total_hours`
    until admin answers, as for any field Screen waits on (#932)."""
    kept = settings(env, stats_window_hours=48, stats_since="2026-11-27T05:00:00Z")
    kept.down = True
    await played(env, HOUR - timedelta(hours=12), "Trial Game", "700", 6000)
    await played(env, HOUR - timedelta(hours=1), "Rocket Game", "900", 60)
    r = await internal(env)
    assert r.status_code == 200, r.text
    assert "total_hours" not in r.json()
    assert [g["name"] for g in r.json()["games"]] == ["Trial Game", "Rocket Game"]
    kept.down = False
    assert (await internal(env)).json()["total_hours"] == 1.0


async def test_a_name_an_active_and_a_hidden_game_share_is_hidden_as_on_the_live_paths(
    env: Env,
) -> None:
    """#932 (from #889): the stats follow the live paths' rule (catalogue.place): where an active
    and a hidden game claim the same name, the moderator's hide holds, in the top games and in
    the screens' other games alike."""

    def game(gid: str, status: str) -> dict[str, Any]:
        found = {"application_ids": [], "name_aliases": ["Demo Quest"]}
        return {"id": gid, "name": f"Game {gid}", "status": status, "discord": found}

    env.deps.catalogue = catalogue([game("g1", "active"), game("g2", "hidden")])
    await played(env, HOUR - timedelta(hours=1), "demo quest", None, 120)
    assert (await stats(env))["top_games"] == []
    r = await internal(env)
    assert r.json()["games"] == [] and r.json()["others_hours"] == 0


async def test_the_screens_count_only_from_the_oldest_count_the_bot_keeps(env: Env) -> None:
    """#918: a screen keeps the counts it heard for a day; once the event's counts are gone here
    (deleted by hand), they leave the screens' graphs and peaks too."""
    await hour(env, HOUR - timedelta(hours=5), 4.0, 10)
    await minutes(env, HOUR - timedelta(minutes=30), 2)
    assert (await internal(env)).json()["counts_from"] == iso(HOUR - timedelta(hours=5))
    await env.sql("ev-a", "DELETE FROM bot_counts_hour")
    assert (await internal(env)).json()["counts_from"] == iso(HOUR - timedelta(minutes=30))
    await env.sql("ev-a", "DELETE FROM bot_counts_minute")
    assert (await internal(env)).json()["counts_from"] is None


def test_a_detected_game_s_spellings_tied_on_minutes_name_it_as_playing_now_does() -> None:
    """Among spellings with equal minutes, the first in order, as presence_paths.py's Playing
    now: the same game never shows under two names on one screen."""
    rows = [
        {"name": name, "application_id": "900", "minutes": 30}
        for name in ("Zeta Rocket", "Alpha Rocket")
    ]
    [game] = tally(rows, Catalogue()).games
    assert game["name"] == "Alpha Rocket"
