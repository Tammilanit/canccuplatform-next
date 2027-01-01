"""A corrected result (contracts/finals.md, A corrected result): the app undoes its latest result,
so the match is pending again, the round made from it is gone and a finished season is active
again. The reader knows a result only from what it told; so a told match that is open again, or
decided otherwise (an undo and the new result in one read), is undone, and a told match that is
gone was in a round the app made again.

What followed from it is forgotten, so it is told as new: the undone match, every later round and
its matches, the final's teams when the final could change, and the champions."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any


@dataclass
class Told:
    key: str
    round: int | None
    result: list[str] | None


@dataclass
class Undo:
    events: list[dict[str, Any]] = field(default_factory=list)
    """`bot.finals.result_undone`'s data, one per match seen undone."""
    forget: list[str] = field(default_factory=list)
    champions: bool = False
    """The champions' key is among `forget`: their post says the result is being corrected."""


def told_rows(rows: list[Any]) -> list[Told]:
    return [
        Told(
            r["news_key"],
            r["round"],
            None if r["result"] is None else json.loads(r["result"]),
        )
        for r in rows
    ]


def undo(v: dict[str, Any], told: list[Told]) -> Undo:
    """What the view says was undone of the told news of its season."""
    s = v["season"]
    out = Undo()
    if s["state"] not in ("active", "finished"):
        return out  # a cancelled season's matches are gone with it: nothing was corrected
    prefix = f"s{s['id']}:"
    found = {m["id"]: (r, m) for r in v["rounds"] for m in r["matches"]}
    cut: int | None = None
    for t in told:
        if not t.key.startswith(prefix + "m") or t.round is None or t.result is None:
            continue
        here = found.get(t.key.removeprefix(prefix + "m"))
        if here is None:
            cut = t.round if cut is None else min(cut, t.round)
            continue
        r, m = here
        if m["result"] == t.result:
            continue
        out.forget.append(t.key)
        cut = r["round"] + 1 if cut is None else min(cut, r["round"] + 1)
        match = {k: m[k] for k in ("id", "slot", "game", "teams")}
        round_ = {k: r[k] for k in ("round", "name", "format")}
        season = {k: s[k] for k in ("id", "name", "format", "mode")}
        out.events.append({"season": season, "round": round_, "match": match})
    if cut is None:
        return out
    final = v["rounds"][-1]["round"] if v["rounds"] else 0
    for t in told:
        rest = t.key.removeprefix(prefix)
        later_round = rest.startswith("r") and rest[1:].isdigit() and int(rest[1:]) >= cut
        later_match = rest.startswith("m") and t.round is not None and t.round >= cut
        if later_round or later_match:
            out.forget.append(t.key)
    if cut <= final:
        out.forget.append(prefix + "final")
    out.forget.append(prefix + "champions")
    out.champions = any(t.key == prefix + "champions" for t in told)
    return out
