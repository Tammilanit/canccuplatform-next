"""The class of #930 and #975 (#990; contracts/bot.md, Counts): while admin has not answered the
event's first read of the bot's settings, the window falls back to the default 96 hours with no
reset (#932). No stats answer may then present that window as the event's own: every answer says
`window_defaulted`, and leaves out what only the settings can say (the reset, and the total from
it); the Overview leaves its section out.

The table holds every stats answer and every field of it. A new endpoint, or a new field, fails
`test_the_table_holds_every_stats_answer` or the exact comparison until it is added here, with
what it may say in each case."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from datetime import timedelta
from typing import Any

import pytest
from conftest import Env
from fakes import FakeSettings
from lanstage_kit import ServiceIdentity
from test_guild import bound
from test_pages import page, ready, words
from test_presence_paths import KEY
from test_stats import HOUR, hour, played
from test_stats_window import internal, stats

from lanstage_bot import stats as stats_routes

# The event's own window: 3 hours (07:00 to 10:00), counted from the reset at 05:00.
OWN = {"stats_window_hours": 3, "stats_since": "2026-11-27T05:00:00Z"}


async def counts(env: Env) -> None:
    """A trial before the reset, an hour after it but before the window, and one in the window."""
    await played(env, HOUR - timedelta(hours=8), "Trial Game", "700", 600)
    await played(env, HOUR - timedelta(hours=4), "Mid Game", "800", 120)
    await played(env, HOUR - timedelta(hours=1), "Rocket Game", "900", 60)
    for back in (8, 1):
        await hour(env, HOUR - timedelta(hours=back), 4, 1)


def game(name: str, app: str, player_hours: float, previous_rank: int | None) -> dict[str, Any]:
    return {
        "game_id": None,
        "application_id": app,
        "name": name,
        "player_hours": player_hours,
        "peak_players": 2,
        "previous_rank": previous_rank,
    }


def screen_hour(back: int, top_game: str, player_hours: float, counted: bool) -> dict[str, Any]:
    """An hour of the screens' series (#987): `counted` with test_stats.hour's counts."""
    return {
        "hour": (HOUR - timedelta(hours=back)).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "online": 3 if counted else None,
        "in_voice": 2 if counted else None,
        "messages": 1 if counted else None,
        "player_hours": player_hours,
        "top_game": top_game,
    }


def series(*back: int) -> list[dict[str, Any]]:
    return [
        {
            "hour": (HOUR - timedelta(hours=b)).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "online": 4.0,
            "online_max": 3,
            "in_voice": 1.5,
            "messages": 1,
        }
        for b in back
    ]


OWN_GAMES = [game("Rocket Game", "900", 1.0, None)]
DEFAULT_GAMES = [
    game("Trial Game", "700", 10.0, 1),
    game("Mid Game", "800", 2.0, 2),
    game("Rocket Game", "900", 1.0, None),
]
# The screens' read says each game's last place (#1108): on the first list seen, its own; on a
# defaulted list, which no screen shows, its own too, and the kept places stay as they were.
SCREEN_OWN_GAMES = [game("Rocket Game", "900", 1.0, 1)]
SCREEN_DEFAULT_GAMES = [
    game("Trial Game", "700", 10.0, 1),
    game("Mid Game", "800", 2.0, 2),
    game("Rocket Game", "900", 1.0, 3),
]


async def overview(env: Env) -> dict[str, Any]:
    """The Overview's statistics section as fields: its line, or nothing."""
    r = await page(env, "/")
    assert r.status_code == 200, r.text
    text = words(r)
    if "Statistics on the screens" not in text:
        return {}
    section = text.split("Statistics on the screens", 1)[1].split("</section>", 1)[0]
    line = section.split('<p class="lanstage-muted">', 1)[1].split("</p>", 1)[0]
    return {"statistics": line}


async def api(env: Env) -> dict[str, Any]:
    return await stats(env)


async def screens(env: Env) -> dict[str, Any]:
    r = await internal(env)
    assert r.status_code == 200, r.text
    body: dict[str, Any] = r.json()
    return body


async def played_for_games(env: Env) -> dict[str, Any]:
    headers = ServiceIdentity("games", KEY).headers("bot")
    async with env.client("bot:8080") as c:
        r = await c.get("/internal/bot/games/played?tenant_id=ev-a", headers=headers)
    assert r.status_code == 200, r.text
    body: dict[str, Any] = r.json()
    return body


Read = Callable[[Env], Awaitable[dict[str, Any]]]

# Per answer: how to read it, and its whole body with the event's own window and with the default.
TABLE: dict[str, tuple[Read, dict[str, Any], dict[str, Any]]] = {
    "GET /api/bot/stats": (
        api,
        {
            "hours": series(1),
            "top_games": OWN_GAMES,
            "window_hours": 3,
            "since": "2026-11-27T05:00:00Z",
            "window_defaulted": False,
        },
        {
            "hours": series(8, 1),
            "top_games": DEFAULT_GAMES,
            "window_hours": 96,
            "window_defaulted": True,
        },
    ),
    "GET /internal/bot/stats/games": (
        screens,
        {
            "since": "2026-11-27T05:00:00Z",
            "window_hours": 3,
            "window_defaulted": False,
            "games": SCREEN_OWN_GAMES,
            "others_hours": 0.0,
            "counts_from": "2026-11-27T02:00:00Z",
            "hours": [
                screen_hour(4, "Mid Game", 2.0, False),
                screen_hour(1, "Rocket Game", 1.0, True),
            ],
            "total_hours": 3.0,
        },
        {
            "window_hours": 96,
            "window_defaulted": True,
            "games": SCREEN_DEFAULT_GAMES,
            "others_hours": 0.0,
            "counts_from": "2026-11-27T02:00:00Z",
            "hours": [
                screen_hour(8, "Trial Game", 10.0, True),
                screen_hour(4, "Mid Game", 2.0, False),
                screen_hour(1, "Rocket Game", 1.0, True),
            ],
        },
    ),
    "GET /internal/bot/games/played": (
        played_for_games,
        {
            "since": "2026-11-27T05:00:00Z",
            "window_defaulted": False,
            "games": [{"game_id": "g_800", "minutes": 120}, {"game_id": "g_900", "minutes": 60}],
        },
        {
            "window_defaulted": True,
            "games": [
                {"game_id": "g_700", "minutes": 600},
                {"game_id": "g_800", "minutes": 120},
                {"game_id": "g_900", "minutes": 60},
            ],
        },
    ),
    "Overview": (
        overview,
        {
            "statistics": "The screens' top games add up player-hours over the last 3 hours,"
            " counted from 05:00. Their peaks and graphs count from the same moment."
        },
        {},
    ),
}


def test_the_table_holds_every_stats_answer() -> None:
    """Every read of the statistics module, and the Overview, which shows them."""
    reads = {
        f"GET {route.path}"
        for route in stats_routes.ROUTES + stats_routes.INTERNAL
        if "GET" in (route.methods or set())
    }
    assert set(TABLE) == reads | {"Overview"}


class Kit(FakeSettings):
    """The kit's SettingsClient as it is: a read that worked is cached until the settings change,
    so admin going down after it changes nothing."""

    read: bool = False

    async def ensure(self) -> None:
        if self.read:
            return
        await super().ensure()
        self.read = True


@pytest.mark.parametrize("answer", list(TABLE))
@pytest.mark.parametrize("case", ["admin answers", "admin down first", "admin down after a read"])
async def test_no_answer_presents_the_default_window_as_the_events_own(
    env: Env, answer: str, case: str
) -> None:
    await bound(env)
    await ready(env)
    await counts(env)
    kit = Kit(dict(OWN))
    env.deps.settings = kit
    read, own, defaulted = TABLE[answer]
    if case == "admin down first":
        kit.down = True
        # Places a screen showed before, which a list it does not show must leave alone.
        await env.keys.hash_write("bot:places:ev-a", {"*": "1", "app:900": "2:1"}, [], 60_000)
    elif case == "admin down after a read":
        await read(env)
        kit.down = True
    expected = defaulted if case == "admin down first" else own
    kept = await env.keys.hash_read("bot:places:ev-a")
    assert await read(env) == expected
    # A defaulted list is one no screen shows: it may not move the places the arrows count from
    # (#1108).
    if case == "admin down first":
        assert await env.keys.hash_read("bot:places:ev-a") == kept
