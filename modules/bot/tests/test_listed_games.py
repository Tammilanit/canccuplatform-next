"""Only Discord's listed games count, an ignored game is gone from every read the bot serves and
comes back with its past hours on un-ignore, and games reads player-time per game for its order
(contracts/bot.md, Counts and Who plays what; #1262). The stand-in list's ids are fake."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from conftest import Env
from lanstage_kit import ServiceIdentity
from test_presence_paths import KEY, get, serving
from test_stats import HOUR, catalogue, hour, played
from test_stats_window import internal, settings, stats

from lanstage_bot.catalogue import ListCopy

ARENA, RACER = "700", "800"
LIST = ListCopy.of(
    1,
    [
        {"id": ARENA, "name": "Demo Arena", "aliases": ["demo arena"]},
        {"id": RACER, "name": "Hidden Thing", "aliases": []},
    ],
)


def entry(app: str, name: str, status: str) -> dict[str, Any]:
    return {
        "id": f"g_{app}",
        "name": name,
        "status": status,
        "discord": {"application_ids": [app], "name_aliases": [name]},
    }


async def reads(env: Env) -> dict[str, Any]:
    """Every read the bot serves that names games, as the names each one shows."""
    top = await stats(env)
    screens = (await internal(env)).json()
    playing = (await get(env, "playing")).json()
    return {
        "stats": [g["name"] for g in top["top_games"]],
        "screens": [g["name"] for g in screens["games"]],
        "total_hours": screens["total_hours"],
        "hour_tops": [h["top_game"] for h in screens["hours"]],
        "playing": [g["name"] for g in playing["games"]],
    }


async def test_an_ignored_game_leaves_every_read_and_comes_back_with_its_hours(env: Env) -> None:
    settings(env, stats_window_hours=48)
    entries: list[dict[str, Any]] = []
    env.deps.catalogue = catalogue(entries, LIST)
    await serving(env)
    at = HOUR - timedelta(hours=1)
    await hour(env, at, 3.0, 5)
    await played(env, at, "Demo Arena", ARENA, 120)
    await played(env, at, "Hidden Thing", RACER, 60)
    await played(env, at, "Someone's Free Text", None, 600)
    before = await reads(env)
    assert before == {
        "stats": ["Demo Arena", "Hidden Thing"],
        "screens": ["Demo Arena", "Hidden Thing"],
        "total_hours": 3.0,
        "hour_tops": ["Demo Arena"],
        "playing": ["Demo Arena", "Hidden Thing"],
    }

    entries[:] = [entry(ARENA, "Demo Arena", "hidden")]
    ignored = await reads(env)
    assert ignored == {
        "stats": ["Hidden Thing"],
        "screens": ["Hidden Thing"],
        "total_hours": 1.0,
        "hour_tops": ["Hidden Thing"],
        "playing": ["Hidden Thing"],
    }

    entries[:] = [entry(ARENA, "Demo Arena", "active")]
    assert await reads(env) == before


async def test_the_minute_stores_listed_games_only_and_publishes_no_ignored_one(env: Env) -> None:
    from lanstage_bot.catalogue import Catalogue
    from lanstage_bot.counts import listed_only

    acts: list[dict[str, Any]] = [
        {"application_id": ARENA, "name": "Demo Arena", "players": 2},
        {"application_id": RACER, "name": "Hidden Thing", "players": 1},
        {"application_id": None, "name": "demo arena", "players": 1},
        {"application_id": None, "name": "Some free text", "players": 4},
        {"application_id": "199999999999999999", "name": "Not listed", "players": 3},
    ]
    kept, shown = listed_only(acts, Catalogue([entry(RACER, "Hidden Thing", "hidden")], LIST))
    assert kept == acts[:3]
    assert shown == [acts[0], acts[2]]
    # Before the bot holds a catalogue, #916's rule: Discord's detected activities, no free text.
    kept, shown = listed_only(acts, Catalogue())
    assert kept == shown == [acts[0], acts[1], acts[4]]


async def test_games_reads_player_time_per_game_since_the_reset(env: Env) -> None:
    settings(env, stats_window_hours=2, stats_since=(HOUR - timedelta(hours=10)).isoformat())
    env.deps.catalogue = catalogue([entry(RACER, "Hidden Thing", "hidden")], LIST)
    await played(env, HOUR - timedelta(hours=20), "Demo Arena", ARENA, 600)  # before the reset
    await played(env, HOUR - timedelta(hours=6), "Demo Arena", ARENA, 90)  # past the window
    await played(env, HOUR - timedelta(hours=1), "demo arena", None, 30)
    await played(env, HOUR - timedelta(hours=1), "Hidden Thing", RACER, 60)
    await played(env, HOUR - timedelta(hours=1), "Free text", None, 60)
    headers = ServiceIdentity("games", KEY).headers("bot")
    async with env.client("bot:8080") as c:
        r = await c.get("/internal/bot/games/played?tenant_id=ev-a", headers=headers)
        assert r.status_code == 200
        assert r.json() == {
            "since": (HOUR - timedelta(hours=10)).isoformat().replace("+00:00", "Z"),
            "window_defaulted": False,
            "games": [{"game_id": f"g_{ARENA}", "minutes": 120}],
        }
        other = ServiceIdentity("screen", KEY).headers("bot")
        r = await c.get("/internal/bot/games/played?tenant_id=ev-a", headers=other)
        assert r.status_code == 403
        r = await c.get("/internal/bot/games/played?tenant_id=ev-nobody", headers=headers)
        assert r.status_code == 404
