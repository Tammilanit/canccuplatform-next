"""Mini tourney answers for the tests: the recorded stages of one made-up season (tests/finals/)
and a whole season built for each of the app's eight formats, as the app's ladder plays it."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

HERE = Path(__file__).parent / "finals"


def stage(name: str) -> dict[str, Any]:
    """`signup`, `start`, `live3`, `live5` (a lobby code on the final) or `done`."""
    found: dict[str, Any] = json.loads((HERE / f"season-{name}.json").read_text())
    return found


Game = tuple[int, int, list[int], list[int] | None]
"""(round, slot, teams, result)."""

# format: (rounds as (name, mode, advance), the games of a whole season, the champion)
SEASONS: dict[str, tuple[list[tuple[str, str, int]], list[Game], int]] = {
    "eight": (
        [
            ("Round 1", "cashout", 1),
            ("Round 2", "quickcash", 1),
            ("Semifinal", "cashout", 2),
            ("Final (Best of 3)", "final", 1),
        ],
        [
            (1, 1, [1, 2, 3, 4], [1]),
            (1, 2, [5, 6, 7, 8], [5]),
            (2, 1, [2, 6, 3], [2]),
            (2, 2, [4, 7, 8], [7]),
            (3, 1, [1, 5, 2, 7], [1, 7]),
            (4, 1, [1, 7], [1]),
            (4, 2, [1, 7], [1]),
        ],
        1,
    ),
    "six": (
        [
            ("Opening Quick Cash", "quickcash", 1),
            ("Losers Cashout", "cashout", 2),
            ("Semifinal", "cashout", 2),
            ("Final", "final", 1),
        ],
        [
            (1, 1, [1, 2, 3], [1]),
            (1, 2, [4, 5, 6], [4]),
            (2, 1, [2, 3, 5, 6], [3, 6]),
            (3, 1, [1, 4, 3, 6], [4, 6]),
            (4, 1, [4, 6], [6]),
            (4, 2, [4, 6], [4]),
            (4, 3, [4, 6], [4]),
        ],
        4,
    ),
    "nine": (
        [
            ("Quick Cash", "quickcash", 2),
            ("Second Chance Quick Cash", "quickcash", 2),
            ("Cashout", "cashout", 2),
            ("Semifinal", "cashout", 2),
            ("Final", "final", 1),
        ],
        [
            (1, 1, [1, 2, 3], [1, 2]),
            (1, 2, [4, 5, 6], [4, 5]),
            (1, 3, [7, 8, 9], [7, 8]),
            (2, 1, [3, 6, 9], [3, 6]),
            (3, 1, [1, 4, 7, 3], [1, 4]),
            (3, 2, [2, 5, 8, 6], [2, 5]),
            (4, 1, [1, 4, 2, 5], [2, 4]),
            (5, 1, [2, 4], [2]),
            (5, 2, [2, 4], [2]),
        ],
        2,
    ),
    "twelve": (
        [
            ("Round 1", "cashout", 2),
            ("Quick Cash", "quickcash", 1),
            ("Round 3", "cashout", 3),
            ("Second Chance", "cashout", 2),
            ("Semifinal", "cashout", 2),
            ("Final", "final", 1),
        ],
        [
            (1, 1, [1, 2, 3, 4], [1, 2]),
            (1, 2, [5, 6, 7, 8], [5, 6]),
            (1, 3, [9, 10, 11, 12], [9, 10]),
            (2, 1, [3, 7, 11], [3]),
            (2, 2, [4, 8, 12], [8]),
            (3, 1, [1, 5, 9, 3], [1, 5, 9]),
            (3, 2, [2, 6, 10, 8], [2, 6, 10]),
            (4, 1, [5, 9, 6, 10], [6, 9]),
            (5, 1, [1, 2, 6, 9], [1, 9]),
            (6, 1, [1, 9], [9]),
            (6, 2, [1, 9], [1]),
            (6, 3, [1, 9], [9]),
        ],
        9,
    ),
    "four": (
        [("Cashout", "cashout", 1), ("Quick Cash Series", "quickcash", 1), ("Final", "final", 1)],
        [
            (1, 1, [1, 2, 3, 4], [1]),
            (2, 1, [2, 3, 4], [2]),
            (2, 2, [2, 3, 4], [3]),
            (2, 3, [2, 3, 4], [3]),
            (3, 1, [1, 3], [1]),
            (3, 2, [1, 3], [1]),
        ],
        1,
    ),
    "fourqc": (
        [("Cashout", "cashout", 1), ("Quick Cash", "quickcash", 1), ("Final", "final", 1)],
        [
            (1, 1, [1, 2, 3, 4], [2]),
            (2, 1, [1, 3, 4], [4]),
            (3, 1, [2, 4], [4]),
            (3, 2, [2, 4], [4]),
        ],
        4,
    ),
    "three": (
        [("Quick Cash", "quickcash", 1), ("HEAD2HEAD", "quickcash", 1), ("Final", "final", 1)],
        [(1, 1, [1, 2, 3], [3]), (2, 1, [1, 2], [1]), (3, 1, [3, 1], [3]), (3, 2, [3, 1], [3])],
        3,
    ),
    "threeqc": (
        [("Quick Cash Series", "quickcash", 3), ("Final", "final", 1)],
        [
            (1, 1, [1, 2, 3], [1, 2, 3]),
            (1, 2, [1, 2, 3], [2, 1, 3]),
            (1, 3, [1, 2, 3], [1, 3, 2]),
            (2, 1, [1, 2], [2]),
            (2, 2, [1, 2], [1]),
            (2, 3, [1, 2], [1]),
        ],
        1,
    ),
}


def built(fmt: str, *, rounds_of: str | None = None, lobby: str | None = None) -> dict[str, Any]:
    """A finished season of `fmt`, played as the season of `rounds_of` (default: `fmt`)."""
    rounds, games, champion = SEASONS[rounds_of or fmt]
    teams = sorted({t for _, _, ts, _ in games for t in ts})
    return {
        "individuals": {"count": 0, "leftOut": []},
        "season": {
            "id": 4,
            "name": "Frost Open",
            "state": "finished",
            "format": fmt,
            "created_at": "2026-12-29 18:00:00",
            "started_at": "2026-12-29 18:30:00",
            "finished_at": "2026-12-29 21:10:00",
            "arena_other": "ARENA ONE",
            "arena_final": "ARENA TWO",
            "mode": "teams",
            "availability_locked": 0,
        },
        "teams": [
            {"id": t, "name": f"Team {t}", "players": [f"P{t}a", f"P{t}b", f"P{t}c"]} for t in teams
        ],
        "matches": [
            {
                "id": i + 1,
                "round": r,
                "slot": s,
                "format": rounds[r - 1][1],
                "status": "done" if res else "pending",
                "teams": ts,
                "lobbyId": lobby,
                "result": res,
                "reportedBy": [],
                "disputed": False,
            }
            for i, (r, s, ts, res) in enumerate(games)
        ],
        "rounds": {
            str(i + 1): {"name": n, "format": m, "advance": a} for i, (n, m, a) in enumerate(rounds)
        },
        "capacity": len(teams),
        "champion": champion,
        "rankingChanges": None,
    }
