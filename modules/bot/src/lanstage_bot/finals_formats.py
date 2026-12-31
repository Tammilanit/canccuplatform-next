"""The mini tourney's eight formats as data (contracts/finals.md, The internal read): where each
match's places go next, and the season's places once the champions are known. The app gives
neither: it sends the rounds and the matches made so far. Read from the app's ladder at the
version the issue names, never copied. An unknown format has no targets and only the champions'
place: it is shown as plain rounds, never an error.

A target is `{"place": 1, "round": 3, "slot": 1}`; `place` `"rest"` is everyone the match does
not place, and `slot` None a match drawn at random from a pool of several (the app reshuffles
there, so which match is not known before it is made). In a round played as a series (the
final, `four`'s second round, `threeqc`'s first), every game is one slot: slot 1."""

from __future__ import annotations

from typing import Any

Target = tuple[int | str, int, int | None]
"""(place or "rest", round, slot or None)."""


def _to(round_: int, *places: int | str, slot: int | None = 1) -> list[Target]:
    return [(p, round_, slot) for p in places]


# TARGETS[format][round] = one list of targets per slot (1-based), the final round left out.
TARGETS: dict[str, dict[int, list[list[Target]]]] = {
    "eight": {
        1: [_to(3, 1) + _to(2, "rest", slot=None)] * 2,
        2: [_to(3, 1)] * 2,
        3: [_to(4, 1, 2)],
    },
    "six": {
        1: [_to(3, 1) + _to(2, "rest")] * 2,
        2: [_to(3, 1, 2)],
        3: [_to(4, 1, 2)],
    },
    "nine": {
        1: [_to(3, 1, 2, slot=None) + _to(2, "rest")] * 3,
        2: [_to(3, 1, 2, slot=None)],
        3: [_to(4, 1, 2)] * 2,
        4: [_to(5, 1, 2)],
    },
    "twelve": {
        1: [_to(3, 1, 2, slot=None) + _to(2, "rest", slot=None)] * 3,
        2: [_to(3, 1, slot=None)] * 2,
        3: [_to(5, 1) + _to(4, 2, 3)] * 2,
        4: [_to(5, 1, 2)],
        5: [_to(6, 1, 2)],
    },
    "four": {1: [_to(3, 1) + _to(2, "rest")], 2: [_to(3, 1)]},
    "fourqc": {1: [_to(3, 1) + _to(2, "rest")], 2: [_to(3, 1)]},
    "three": {1: [_to(3, 1) + _to(2, "rest")], 2: [_to(3, 1)]},
    "threeqc": {1: [_to(2, 1, 2)]},
}

SERIES: dict[str, set[int]] = {"four": {2}, "threeqc": {1}}
"""Rounds other than the final whose games repeat with the same teams."""

THIRD: dict[str, int] = {"eight": 3, "six": 3, "nine": 4, "twelve": 5}
"""The semifinal: its teams that miss the final share third place."""


def known(fmt: str) -> bool:
    return fmt in TARGETS


def slot_of(fmt: str, round_: int, final_round: int, slot: int) -> int:
    """The match's slot as the bracket draws it: a series' games are one slot."""
    if round_ == final_round or round_ in SERIES.get(fmt, set()):
        return 1
    return slot


def targets(fmt: str, round_: int, slot: int) -> list[dict[str, Any]]:
    rows = TARGETS.get(fmt, {}).get(round_, [])
    if not 1 <= slot <= len(rows):
        return []
    return [{"place": p, "round": r, "slot": s} for p, r, s in rows[slot - 1]]


def places(
    fmt: str, matches: list[dict[str, Any]], final_round: int, champion: int | None
) -> list[dict[str, Any]]:
    """`[{"team_id", "place"}]` once the champions are known: 1 the champions, 2 the other
    finalist, 3 shared by the format's third tier (the app's own ranking bands); others none."""
    if champion is None:
        return []
    finalists = {t for m in matches if m["round"] == final_round for t in m["teams"]}
    out = [{"team_id": champion, "place": 1}]
    out += [{"team_id": t, "place": 2} for t in sorted(finalists - {champion})]
    third: set[int] = set()
    if fmt in THIRD:
        third = {t for m in matches if m["round"] == THIRD[fmt] for t in m["teams"]}
    elif fmt == "four":  # a team that won a game of the second round's series
        third = {m["result"][0] for m in matches if m["round"] == 2 and m.get("result")}
    elif fmt == "fourqc":
        third = {t for m in matches if m["round"] == 2 for t in m["teams"]}
    out += [{"team_id": t, "place": 3} for t in sorted(third - finalists)]
    return out
