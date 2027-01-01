"""The mini tourney's season answer (`GET /api/seasons/:id`) made into the platform's public view
(contracts/finals.md, The internal read). Only what the hall may see is copied, field by field:
never a lobby code, a Discord id, the left-out names during sign-up or a link, so nothing the
view feeds (the read, the events, the stored state) can hold them. An answer that is not the
app's shape raises `Nonsense`: the reader then keeps the last state, as when the app is down."""

from __future__ import annotations

import hashlib
import hmac
import json
from datetime import UTC, datetime
from typing import Any

from . import finals_formats as formats

STATES = {"register", "active", "finished", "cancelled"}


class Nonsense(ValueError):
    """The app answered something that is not its season shape."""


def app_time(value: Any) -> str | None:
    """The app's `2026-12-29 10:17:48` (UTC, no zone) as ISO 8601 with `Z`."""
    if value is None:
        return None
    if not isinstance(value, str):
        raise Nonsense("time")
    try:
        parsed = datetime.strptime(value, "%Y-%m-%d %H:%M:%S").replace(tzinfo=UTC)
    except ValueError as exc:
        raise Nonsense("time") from exc
    return parsed.strftime("%Y-%m-%dT%H:%M:%SZ")


def _int(value: Any) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise Nonsense("id")
    return value


def _ids(value: Any) -> list[int]:
    if not isinstance(value, list):
        raise Nonsense("ids")
    return [_int(v) for v in value]


def _text(value: Any) -> str:
    if not isinstance(value, str):
        raise Nonsense("text")
    return value


def view(raw: Any) -> dict[str, Any]:
    """The season, its teams, its rounds with their matches and targets, the live round, the
    champions and the places."""
    try:
        return _view(raw)
    except Nonsense:
        raise
    except (KeyError, TypeError, AttributeError, ValueError) as exc:  # a round "x": ValueError
        raise Nonsense("shape") from exc


def _view(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict) or not isinstance(raw["season"], dict):
        raise Nonsense("season")
    s = raw["season"]
    state, fmt, mode = _text(s["state"]), _text(s["format"]), _text(s.get("mode") or "teams")
    if state not in STATES:
        raise Nonsense("state")
    teams = [
        {
            "id": str(_int(t["id"])),
            "name": _text(t["name"]),
            "players": [_text(p) for p in t["players"] if p is not None],
        }
        for t in raw["teams"]
    ]
    rounds_raw = raw.get("rounds") or {}
    if not isinstance(rounds_raw, dict):
        raise Nonsense("rounds")
    matches = [_match(m) for m in raw.get("matches") or []]
    numbers = sorted({int(k) for k in rounds_raw} | {m["round"] for m in matches})
    final_round = numbers[-1] if numbers else 0
    rounds = []
    for n in numbers:
        info = rounds_raw.get(str(n)) or {}
        here = [m for m in matches if m["round"] == n]
        rounds.append(
            {
                "round": n,
                "name": _text(info.get("name") or f"Round {n}"),
                "format": _text(info.get("format") or ""),
                "advance": _int(info.get("advance") or 0),
                "matches": [_public_match(fmt, final_round, m) for m in here],
            }
        )
    champion = raw.get("champion")
    champion = None if champion is None else _int(champion)
    capacity = _int(raw.get("capacity") or 0)
    individual = mode == "individual"
    signed_up = len(teams)
    if individual:
        signed_up = _int((raw.get("individuals") or {}).get("count") or 0)
        if state != "register":
            signed_up = sum(len(t["players"]) for t in teams)
    by_id = {t["id"]: t for t in teams}
    left = (raw.get("individuals") or {}).get("leftOut")
    # A count once the season has started, never a name; during sign-up the app's list is who
    # would not fit now, which is nobody's business on a screen.
    left_out = len(left) if state != "register" and isinstance(left, list) else None
    live = [m["round"] for m in matches if m["status"] != "done"] if state == "active" else []
    return {
        "season": {
            "id": str(_int(s["id"])),
            "name": _text(s["name"]),
            "state": state,
            "format": fmt,
            "known_format": formats.known(fmt),
            "mode": mode,
            "created_at": app_time(s.get("created_at")),
            "started_at": app_time(s.get("started_at")),
            "finished_at": app_time(s.get("finished_at")),
            "capacity": capacity * 3 if individual else capacity,
            "signed_up": signed_up,
        },
        # A sign-up season's teams in individual mode are not drawn yet: none are shown.
        "teams": [] if state == "register" and individual else teams,
        "rounds": rounds,
        "live_round": min(live) if live else None,
        "left_out": left_out,
        "champions": None if champion is None else by_id.get(str(champion)),
        "places": [
            {"team_id": str(p["team_id"]), "place": p["place"]}
            for p in formats.places(fmt, matches, final_round, champion)
        ],
    }


def _match(m: Any) -> dict[str, Any]:
    result = m.get("result")
    return {
        "id": _int(m["id"]),
        "round": _int(m["round"]),
        "slot": _int(m["slot"]),
        "status": _text(m["status"]),
        "teams": _ids(m["teams"]),
        "result": None if result is None else _ids(result),
    }


def _public_match(fmt: str, final_round: int, m: dict[str, Any]) -> dict[str, Any]:
    slot = formats.slot_of(fmt, m["round"], final_round, m["slot"])
    return {
        "id": str(m["id"]),
        "slot": slot,
        "game": m["slot"],
        "status": "done" if m["status"] == "done" else "open",
        "teams": [str(t) for t in m["teams"]],
        "result": None if m["result"] is None else [str(t) for t in m["result"]],
        "targets": formats.targets(fmt, m["round"], slot),
    }


def disputes(raw: Any) -> list[str]:
    """The matches two teams reported differently and nobody decided yet: the crew's message
    (finals_crew.py), never the view, so the screens and the events never know of it."""
    return [
        str(m["id"])
        for m in raw.get("matches") or []
        if m.get("disputed") is True and m.get("status") != "done"
    ]


def marks(raw: dict[str, Any], key: str) -> dict[str, str]:
    """Per match, a keyed digest of what counts as play: its result, which teams reported and its
    lobby code. Kept instead of the values, so a change shows after a restart while the code
    itself is never stored; keyed with the connection's key, so a short code cannot be found
    from its digest."""
    out: dict[str, str] = {}
    for m in raw.get("matches") or []:
        seen = [m.get("result"), m.get("reportedBy") or [], m.get("lobbyId")]
        if seen == [None, [], None]:
            continue
        text = json.dumps(seen, sort_keys=True, default=str).encode()
        out[str(m.get("id"))] = hmac.new(key.encode(), text, hashlib.sha256).hexdigest()[:32]
    return out


def active_changed(before: dict[str, str], after: dict[str, str]) -> bool:
    return any(before.get(k) != v for k, v in after.items())
