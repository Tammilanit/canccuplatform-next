"""The news in a season's view (contracts/finals.md, Events): each piece has a key, and the reader
tells a key once (the told table). A view says everything that has happened so far; the keys
make that a stream of news, in the order a season goes: sign-up opened, teams drawn, a round
began, a result, the final known, champions, cancelled."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

PREFIX = "bot.finals."


def _season(v: dict[str, Any]) -> dict[str, Any]:
    s = v["season"]
    return {k: s[k] for k in ("id", "name", "format", "mode")}


def _round(r: dict[str, Any]) -> dict[str, Any]:
    return {k: r[k] for k in ("round", "name", "format")}


def _team(v: dict[str, Any], team_id: str) -> dict[str, Any]:
    for t in v["teams"]:
        if t["id"] == team_id:
            return dict(t)
    return {"id": team_id, "name": "", "players": []}


def news(v: dict[str, Any]) -> list[tuple[str, str, dict[str, Any]]]:
    """(key, event type, data) for everything the view says has happened, in order."""
    s = v["season"]
    sid, state = s["id"], s["state"]
    base = {"season": _season(v)}
    out: list[tuple[str, str, dict[str, Any]]] = []
    if state == "register":
        data = {**base, "capacity": s["capacity"], "signed_up": s["signed_up"]}
        out.append((f"s{sid}:opened", "signup_opened", data))
    if state in ("active", "finished") and v["teams"]:
        out.append((f"s{sid}:drawn", "teams_drawn", {**base, "teams": v["teams"]}))
    rounds = v["rounds"]
    final = rounds[-1] if rounds else None
    for r in rounds:
        if not r["matches"]:
            continue
        matches = [{k: m[k] for k in ("id", "slot", "game", "teams")} for m in r["matches"]]
        data = {**base, "round": _round(r), "matches": matches}
        out.append((f"s{sid}:r{r['round']}", "round_started", data))
        for m in r["matches"]:
            if m["result"] is None:
                continue
            match = {k: m[k] for k in ("id", "slot", "game", "teams", "result")}
            data = {**base, "round": _round(r), "match": match}
            out.append((f"s{sid}:m{m['id']}", "match_decided", data))
        if final is not None and r is final and r["matches"]:
            teams = [_team(v, t) for t in r["matches"][0]["teams"]]
            out.append((f"s{sid}:final", "final_known", {**base, "teams": teams}))
    if v["champions"] is not None:
        data = {**base, "champions": v["champions"], "places": v["places"]}
        out.append((f"s{sid}:champions", "champions", data))
    if state == "cancelled":
        out.append((f"s{sid}:cancelled", "cancelled", base))
    return out


def fresh_champions(v: dict[str, Any], now: datetime, minutes: int) -> bool:
    """On a first read, champions are news only within their time on the screens."""
    finished = v["season"]["finished_at"]
    if v["champions"] is None or finished is None:
        return False
    at = datetime.fromisoformat(finished.replace("Z", "+00:00"))
    return now - at <= timedelta(minutes=minutes)
