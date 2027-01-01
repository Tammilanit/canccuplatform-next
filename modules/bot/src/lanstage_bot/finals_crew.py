"""The crew's Finals messages (contracts/bot.md, Finals posts), decided on each read: "Sign-up is
full" when a season in sign-up first reaches its places (again only after it dropped below and
filled again, at most once an hour), and "two teams reported different results" for a match with
two different reports, a minute after it was first seen so, since the second of two equal
reports decides a match at once.

Each message is queued with its time (finals_posts.py), and checked again against the last read
when it is due (`still_true`): a season deleted or cancelled, or a match decided, meanwhile
sends none."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

FULL_AGAIN = timedelta(hours=1)
DISPUTE_WAIT = timedelta(minutes=1)


def _full(v: dict[str, Any] | None) -> bool:
    if v is None or v["season"]["state"] != "register":
        return False
    s = v["season"]
    return bool(s["capacity"] > 0 and s["signed_up"] >= s["capacity"])


def _where(v: dict[str, Any], match_id: str) -> tuple[str, int] | None:
    for r in v["rounds"]:
        for m in r["matches"]:
            if m["id"] == match_id:
                return str(r["name"]), int(m["game"])
    return None


def crew(
    v: dict[str, Any] | None,
    disputes: list[str],
    before: dict[str, Any],
    now: datetime,
    first: bool,
) -> tuple[dict[str, Any], list[tuple[str, datetime, dict[str, Any]]]]:
    """The new memory, and the messages as (key, due, body). A newly connected app's full
    sign-up or dispute is what it was before: nothing is told of it. Its disputes stay `old`
    while they stay disputed; one decided and disputed again later is new."""
    old = disputes if first else [m for m in before.get("old", []) if m in disputes]
    memory: dict[str, Any] = {
        "disputed": disputes,
        "old": old,
        "full_told": before.get("full_told"),
    }
    messages: list[tuple[str, datetime, dict[str, Any]]] = []
    if v is None:
        return memory | {"full": None}, messages
    s = v["season"]
    season = {"id": s["id"], "name": s["name"]}
    full = _full(v)
    memory["full"] = s["id"] if full else None
    if full and before.get("full") != s["id"] and not first:
        told = before.get("full_told") or {}
        last = told.get("at")
        if told.get("season") != s["id"] or last is None or now - _at(last) >= FULL_AGAIN:
            stamp = now.strftime("%Y%m%dT%H%M%S")
            messages.append((f"s{s['id']}:full:{stamp}", now, {"kind": "full", "season": season}))
            memory["full_told"] = {"season": s["id"], "at": now.isoformat()}
    if not first:
        for match_id in (m for m in disputes if m not in old):
            where = _where(v, match_id)
            if where is None:
                continue
            body = {"kind": "disputed", "season": season, "round": where[0], "match": where[1]}
            body["match_id"] = match_id
            messages.append((f"s{s['id']}:d{match_id}", now + DISPUTE_WAIT, body))
    return memory, messages


def _at(value: str) -> datetime:
    return datetime.fromisoformat(value)


def still_true(body: dict[str, Any], v: dict[str, Any] | None, memory: dict[str, Any]) -> bool:
    """A crew message that is due goes only while the last read still says so."""
    if v is None or v["season"]["id"] != body["season"]["id"]:
        return False  # the season was deleted, or another one is read now
    if body["kind"] == "full":
        return _full(v)
    return v["season"]["state"] == "active" and body["match_id"] in memory.get("disputed", [])
