"""Matching an activity to the games catalogue (contracts/games.md, The catalogue): the event's
entries first, the application id before the names; then Discord's list. A hidden game is left
out, a merged one counts where it was merged, and nothing unlisted is a game."""

from __future__ import annotations

import asyncio
from typing import Any

import httpx
from lanstage_kit import ServiceIdentity

from lanstage_bot.catalogue import HIDDEN, Catalogue, GamesReader, ListCopy, no_games

DEMO_QUEST, BLOCKS, ROCKET = "100000000000000001", "100000000000000002", "100000000000000003"


def entry(
    gid: str, name: str, apps: list[str], aliases: list[str], status: str = "active", **o: Any
) -> dict[str, Any]:
    return {
        "id": gid,
        "name": name,
        "status": status,
        "discord": {"application_ids": apps, "name_aliases": aliases},
        **o,
    }


LIST = ListCopy.of(
    3,
    [
        {"id": DEMO_QUEST, "name": "Demo Quest", "aliases": ["DQ"]},
        {"id": BLOCKS, "name": "Block Builder", "aliases": []},
        {"id": ROCKET, "name": "Rocket Game", "aliases": ["Rocket"]},
    ],
)


def test_a_listed_game_counts_by_its_id_or_name_before_it_is_an_entry() -> None:
    cat = Catalogue([], LIST)
    assert cat.place("anything", BLOCKS) == {"id": f"g_{BLOCKS}", "name": "Block Builder"}
    assert cat.place("  dq ", None) == {"id": f"g_{DEMO_QUEST}", "name": "Demo Quest"}
    assert cat.place("ROCKET", "199999999999999999") == {"id": f"g_{ROCKET}", "name": "Rocket Game"}


def test_nothing_unlisted_is_a_game() -> None:
    cat = Catalogue([], LIST)
    assert cat.place("My homebrew thing", None) is None
    assert cat.place("Not On The List", "199999999999999999") is None
    assert not cat.interim


def test_an_entry_wins_with_its_own_name_and_an_ignored_game_is_left_out() -> None:
    renamed = entry(f"g_{DEMO_QUEST}", "Quest (LAN)", [DEMO_QUEST], ["Demo Quest", "DQ"])
    ignored = entry(f"g_{BLOCKS}", "Block Builder", [BLOCKS], ["Block Builder"], status=HIDDEN)
    cat = Catalogue([renamed, ignored], LIST)
    assert cat.place("Demo Quest", DEMO_QUEST) == renamed
    assert cat.place("Block Builder", None) is HIDDEN
    assert cat.place("x", BLOCKS) is HIDDEN


def test_a_merged_game_counts_where_it_was_merged() -> None:
    into = entry(f"g_{DEMO_QUEST}", "Demo Quest", [DEMO_QUEST], ["Demo Quest"])
    into["discord"]["application_ids"].append(ROCKET)
    merged = entry(f"g_{ROCKET}", "Rocket Game", [], [], status="merged", merged_into=into["id"])
    cat = Catalogue([into, merged], LIST)
    assert cat.place("Rocket Game", ROCKET) == into
    # Even where the merged identifiers are not on the target, the merge is followed.
    cat = Catalogue([entry(into["id"], "Demo Quest", [DEMO_QUEST], []), merged], LIST)
    assert cat.place("Rocket Game", ROCKET)["id"] == into["id"]  # type: ignore[index]


def test_an_active_games_application_id_outranks_a_hidden_games_name() -> None:
    games = [
        entry("g1", "Demo Quest", ["700"], ["Demo Quest"]),
        entry("g3", "Hidden Game", [], ["Demo Quest Beta"], status="hidden"),
    ]
    cat = Catalogue(games, None)
    assert cat.place("Demo Quest Beta", "700") == games[0]
    assert cat.place("Demo Quest Beta", None) is HIDDEN
    hidden_id = Catalogue([entry("g3", "H", ["900"], [], "hidden"), *games], None)
    assert hidden_id.place("Demo Quest", "900") is HIDDEN
    assert cat.place("Nothing known", None) is None


async def test_without_games_the_interim_rule_holds() -> None:
    assert (await no_games("ev-a")).interim


class Games:
    """A games module that answers, or not, and counts what it was asked."""

    def __init__(self) -> None:
        self.up = True
        self.version = 1
        self.entries: list[dict[str, Any]] = []
        self.asked: list[str] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.asked.append(f"{request.url.path}?{request.url.query.decode()}")
        if not self.up:
            return httpx.Response(503)
        if request.url.path == "/internal/games/list":
            if request.url.params.get("since_version") == str(self.version):
                return httpx.Response(200, json={"version": self.version, "unchanged": True})
            games = [{"id": DEMO_QUEST, "name": f"Demo Quest v{self.version}", "aliases": []}]
            return httpx.Response(200, json={"version": self.version, "games": games})
        return httpx.Response(200, json={"catalogue_version": 1, "games": self.entries})


def reader(games: Games, now: list[float]) -> GamesReader:
    http = httpx.AsyncClient(transport=httpx.MockTransport(games.handler))
    identity = ServiceIdentity("bot", b"test-service-key-0123456789abcdef")
    return GamesReader("http://games:8080", identity, http, clock=lambda: now[0])


async def test_the_reader_keeps_the_list_by_version_and_its_last_copy_while_games_is_down() -> None:
    games, now = Games(), [0.0]
    read = reader(games, now)
    assert (await read("ev-a")).place("Demo Quest v1", None) is not None
    now[0] += 400
    assert (await read("ev-a")).place("Demo Quest v1", None) is not None
    assert games.asked.count("/internal/games/list?since_version=1") == 1
    games.version, now[0] = 2, now[0] + 400
    assert (await read("ev-a")).place("Demo Quest v2", None) is not None
    games.up, now[0] = False, now[0] + 400
    cat = await read("ev-a")
    assert cat.listed is not None and cat.place("Demo Quest v2", None) is not None


async def test_the_entries_are_read_again_soon_and_kept_while_games_is_down() -> None:
    games, now = Games(), [0.0]
    read = reader(games, now)
    games.entries = [entry(f"g_{DEMO_QUEST}", "Demo Quest", [DEMO_QUEST], [], status=HIDDEN)]
    assert (await read("ev-a")).place("x", DEMO_QUEST) is HIDDEN
    games.entries = []
    now[0] += 10
    assert (await read("ev-a")).place("x", DEMO_QUEST) is HIDDEN
    now[0] += 30
    assert (await read("ev-a")).place("x", DEMO_QUEST) != HIDDEN
    games.entries = [entry(f"g_{DEMO_QUEST}", "Demo Quest", [DEMO_QUEST], [], status=HIDDEN)]
    now[0] += 31
    assert (await read("ev-a")).place("x", DEMO_QUEST) is HIDDEN
    games.up, now[0] = False, now[0] + 31
    assert (await read("ev-a")).place("x", DEMO_QUEST) is HIDDEN


async def test_before_the_first_copy_the_interim_rule_holds() -> None:
    games, now = Games(), [0.0]
    games.up = False
    assert (await reader(games, now)("ev-a")).interim


async def test_a_failed_entries_read_backs_off_as_a_good_one_does() -> None:
    """#1417: a failed read recorded no time, so every count and read asked games again."""
    games, now = Games(), [0.0]
    games.up = False
    read = reader(games, now)
    await read("ev-a")
    now[0] += 10
    await read("ev-a")
    assert sum("catalogue" in a for a in games.asked) == 1
    now[0] += 30
    await read("ev-a")
    assert sum("catalogue" in a for a in games.asked) == 2


async def test_a_hanging_read_for_one_event_does_not_hold_another() -> None:
    """#1417: one lock for every tenant across the HTTP calls queued all events behind a games
    module that hangs."""
    games, now, hang = Games(), [0.0], asyncio.Event()

    async def handler(request: httpx.Request) -> httpx.Response:
        if request.url.params.get("tenant_id") == "ev-a":
            await hang.wait()
        return games.handler(request)

    http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    identity = ServiceIdentity("bot", b"test-service-key-0123456789abcdef")
    read = GamesReader("http://games:8080", identity, http, clock=lambda: now[0])
    await read("ev-b")  # the list is kept
    hanging = asyncio.create_task(read("ev-a"))
    await asyncio.sleep(0)
    now[0] += 400  # the list is due again too
    assert not (await asyncio.wait_for(read("ev-b"), 1)).interim
    hang.set()
    await hanging
