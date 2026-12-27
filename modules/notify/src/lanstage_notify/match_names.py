"""A match's name in the reader's language (#1657), from the spot's parts the tournament sends
beside its English label (contracts/tournament.md, the spot's parts): its bracket (`single`,
`upper`, `lower`, `third`, `final`, or a heat's `heat`), its place in it (`final`, `semi-final`, a
round number, or the grand final's `second`) and its number in its round. The same words as
Screen's tournament window (modules/screen/src/compose/tourney-words.ts) and Moments
(modules/moments/src/match-label.ts); a match without parts keeps the label it came with."""

from __future__ import annotations

from typing import Any

from .language import say

SIDES = ("single", "upper", "lower")


def _stage(side: Any, place: Any) -> str | None:
    if side == "heat":
        return say("match.stage.heat")
    if side == "third":
        return say("match.stage.third")
    if side == "final":
        return say("match.stage.second_final" if place == "second" else "match.stage.grand_final")
    if side not in SIDES:
        return None
    if isinstance(place, int) and not isinstance(place, bool):
        return say("match.stage.round" if side == "single" else f"match.stage.{side}", n=place)
    if place == "final":
        return say("match.stage.final" if side == "single" else f"match.stage.{side}_final")
    # A lower bracket has no semi-final: its rounds pair winners with the upper's losers.
    if place == "semi-final" and side != "lower":
        return say("match.stage.semi" if side == "single" else "match.stage.upper_semi")
    return None


def match_name(parts: dict[str, Any], label: Any) -> str:
    """ "Yläkaavion välierä · Ottelu 2" from `parts`; else `label` as it stands."""
    stage = _stage(parts.get("round_side"), parts.get("round_place"))
    if stage is None:
        return "" if label is None else str(label)
    n = parts.get("match_number")
    if isinstance(n, int) and not isinstance(n, bool):
        return f"{stage} · {say('match.number', n=n)}"
    return stage
