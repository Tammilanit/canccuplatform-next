"""The personal message when a Finals match is ready (contracts/bot.md, Finals match messages):
the read's side. Which matches call their players, the app's players read, and one row per
person and match (`bot_finals_calls`), written in the read's transaction; the reader's tick sends
them afterwards (finals_calls_send.py).

A match calls its players while it is open; a series (the final, `four`'s second round,
`threeqc`'s first) once, for its first game. The players read names each sign-up's Discord
account and team; it is asked only while the `/finals` switch is on, a match is ready and the
ready matches or their teams' names changed since the last answer (a swap changes the names),
so a season that plays on does not cost a read every 30 s. What it answers is never kept beyond
the told keys (the match, the Discord id): the send finds each person's team in this tick's
answer, or asks once more when a message went later. It is never logged, and never reaches the
view, an event for the whole event or the internal read."""

from __future__ import annotations

import hashlib
import json
import logging
import re
from datetime import datetime, timedelta
from typing import Any

from . import finals_formats as formats
from .deps import Deps
from .finals_app import FinalsError
from .finals_settings import command
from .finals_topic import FINALS
from .guard import strip_foreign_links
from .providers import FINALS as FINALS_PROVIDER
from .providers import opened

log = logging.getLogger("lanstage_bot.finals_calls")

READY = "bot.finals.match_ready"
AGAIN = timedelta(minutes=10)
"""An app that answered 404 (it needs an update) is asked again after this."""
SNOWFLAKE = re.compile(r"^[0-9]{17,20}$")
_TEMPLATE = re.compile(r"\{data\.([a-z_.]+)\}")


def ready(v: dict[str, Any] | None) -> list[tuple[dict[str, Any], dict[str, Any]]]:
    """(round, match) of each match that calls its players now."""
    if v is None or v["season"]["state"] != "active" or not v["rounds"]:
        return []
    fmt, final = v["season"]["format"], v["rounds"][-1]["round"]
    out = []
    for r in v["rounds"]:
        matches = r["matches"]
        if matches and (r["round"] == final or r["round"] in formats.SERIES.get(fmt, set())):
            matches = [min(matches, key=lambda m: m["game"])]  # a series: its first game
        out += [(r, m) for m in matches if m["status"] == "open"]
    return out


def series(v: dict[str, Any], round_: int) -> bool:
    fmt = v["season"]["format"]
    return round_ == v["rounds"][-1]["round"] or round_ in formats.SERIES.get(fmt, set())


def _digest(v: dict[str, Any], calling: list[tuple[dict[str, Any], dict[str, Any]]]) -> str:
    teams = {t["id"]: t["players"] for t in v["teams"]}
    seen = [v["season"]["id"]] + [[m["id"], [teams.get(t) for t in m["teams"]]] for _, m in calling]
    return hashlib.sha256(json.dumps(seen).encode()).hexdigest()[:32]


def _players(body: Any) -> list[tuple[str, str]] | None:
    """(Discord id, team id) of each drawn player with a Discord account; None: not the shape."""
    rows = body.get("players") if isinstance(body, dict) else None
    if not isinstance(rows, list):
        return None
    out = []
    for p in rows:
        if not isinstance(p, dict):
            return None
        uid, team = p.get("discord_user_id"), p.get("team_id")
        if isinstance(team, int) and not isinstance(team, bool):
            team = str(team)
        if isinstance(uid, str) and SNOWFLAKE.match(uid) and isinstance(team, str):
            out.append((uid, team))
    return out


async def ask(
    d: Deps, tenant: str, target: tuple[str, str], season_id: str
) -> tuple[int | None, list[tuple[str, str]] | None]:
    """The app's players read (`target` the address and key): its status (None: it did not
    answer) and the players, or None when it answered nothing usable."""
    address, key = target
    path = f"/api/provider/seasons/{season_id}/players"
    try:
        status, body = await d.finals.send("GET", address, key, path)
    except FinalsError as exc:
        log.warning("the Finals players read of %s failed: %s", tenant, exc.code)
        return None, None
    found = _players(body) if status == 200 else None
    if found is None and status != 404:
        log.warning("the Finals players read of %s answered %s", tenant, status)
    return status, found


async def players(
    d: Deps,
    tenant: str,
    target: tuple[str, str],
    v: dict[str, Any] | None,
    memory: dict[str, Any],
    now: datetime,
) -> tuple[list[tuple[str, str]] | None, dict[str, Any]]:
    """The players read when it is due: the players, or None when it was not asked or did not
    answer, and the read's memory to keep."""
    calling = ready(v)
    if v is None or not calling or await command(d, tenant) is not True:
        return None, memory
    digest = _digest(v, calling)
    tried = memory.get("tried_at")
    again = tried is None or now - datetime.fromisoformat(tried) >= AGAIN
    if digest == memory.get("digest") and (memory.get("players") == "ok" or not again):
        return None, memory
    status, found = await ask(d, tenant, target, v["season"]["id"])
    stamp = {"digest": digest, "tried_at": now.isoformat()}
    if status == 404:  # an app without the read yet: no messages, and the tab says so
        return None, stamp | {"players": "missing"}
    if found is None:
        return None, memory  # asked again at the next read
    return found, stamp | {"players": "ok"}


async def fresh(d: Deps, tenant: str, season_id: str) -> list[tuple[str, str]] | None:
    """The players read asked again at send time, for a message this tick's read did not answer
    for: which team each person plays in is never kept (only the told key is)."""
    async with d.db.tenant(tenant) as conn:
        row = await conn.fetchrow(
            "SELECT c.address, k.secret FROM bot_finals_connections c"
            " LEFT JOIN bot_provider_secrets k ON k.provider = $1",
            FINALS_PROVIDER,
        )
    key = None if row is None else opened(d, tenant, FINALS_PROVIDER, row["secret"])
    if row is None or key is None:
        return None
    return (await ask(d, tenant, (row["address"], key), season_id))[1]


def team_of(v: dict[str, Any], found: list[tuple[str, str]], match_id: str, uid: str) -> str | None:
    """The team the person plays `match_id` in, by the players read; None: not in it."""
    for _, m in ready(v):
        if m["id"] == match_id:
            return next((t for u, t in found if u == uid and t in m["teams"]), None)
    return None


async def write(
    conn: Any,
    v: dict[str, Any] | None,
    found: list[tuple[str, str]] | None,
    first: bool,
    now: datetime,
) -> None:
    """In the read's transaction: the rows of this read's players. A newly connected app's
    first read keeps its keys as told and tells nothing (`old`); a pending row whose person is
    no longer in its match (swapped, or the match decided) goes as `moved`, and is news again
    when they are swapped back in while the match is open."""
    if v is None:
        return
    sid = v["season"]["id"]
    await conn.execute("DELETE FROM bot_finals_calls WHERE season_id <> $1", sid)
    if found is None:
        return
    # Match by match, in the players read's order: the order the messages go in.
    wanted = dict.fromkeys(
        (m["id"], uid) for _, m in ready(v) for uid, team in found if team in m["teams"]
    )
    pending = await conn.fetch(
        "SELECT match_id, discord_user_id FROM bot_finals_calls WHERE done_at IS NULL"
    )
    gone = [r for r in pending if (r["match_id"], r["discord_user_id"]) not in wanted]
    for r in gone:
        await conn.execute(
            "UPDATE bot_finals_calls SET done_at = $3, outcome = 'moved', claimed_until = NULL"
            " WHERE match_id = $1 AND discord_user_id = $2",
            r["match_id"],
            r["discord_user_id"],
            now,
        )
    for match_id, uid in wanted:
        # Swapped out and back in before being told: the match is news again.
        await conn.execute(
            "INSERT INTO bot_finals_calls (match_id, discord_user_id, season_id, created_at,"
            " due_at, done_at, outcome) VALUES ($1, $2, $3, $4, $4, $5, $6)"
            " ON CONFLICT (tenant_id, match_id, discord_user_id) DO UPDATE"
            " SET due_at = EXCLUDED.due_at, done_at = EXCLUDED.done_at,"
            " outcome = EXCLUDED.outcome, claimed_until = NULL"
            " WHERE bot_finals_calls.outcome = 'moved'",
            match_id,
            uid,
            sid,
            now,
            now if first else None,
            "old" if first else None,
        )


def _clean(value: Any) -> str:
    """A name people typed, with no link left in it."""
    return " ".join(strip_foreign_links(str(value), []).split())


def data(v: dict[str, Any], match_id: str, team_id: str) -> dict[str, Any] | None:
    """The message's words as `bot.finals.match_ready`'s data (without `user_id`), or None when
    the match is no longer open or the team no longer in it."""
    names = {t["id"]: t for t in v["teams"]}

    def name(t: str) -> str:
        return _clean(names.get(t, {}).get("name") or f"Team {t}")

    for r, m in ready(v):
        if m["id"] != match_id or team_id not in m["teams"]:
            continue
        s = v["season"]
        return {
            "season": {k: s[k] for k in ("id", "name", "format", "mode")},
            "round": {k: r[k] for k in ("round", "name", "format")},
            "match": {"id": m["id"], "number": None if series(v, r["round"]) else m["game"]},
            "team": {"id": team_id, "name": name(team_id)},
            "players": ", ".join(_clean(p) for p in names.get(team_id, {}).get("players", [])),
            "against": ", ".join(name(t) for t in m["teams"] if t != team_id),
        }
    return None


def _holds(cond: dict[str, Any], found: dict[str, Any]) -> bool:
    """A trigger's condition (`exists`, or `eq` with a value) on the message's data, as Notify
    holds it; a field the data lacks is null."""
    at: Any = found
    for part in cond["field"].removeprefix("data.").split("."):
        at = at.get(part) if isinstance(at, dict) else None
    return at is not None if cond["op"] == "exists" else bool(at == cond.get("value"))


def words(found: dict[str, Any], lang: str) -> tuple[str, str]:
    """(title, body) in `lang`, from the `finals` topic's own triggers: the bot's message to a
    person without an account says what Notify says to one with an account."""
    trigger = next(
        t
        for t in FINALS["triggers"]
        if t["event"] == READY and all(_holds(c, found) for c in t["where"])
    )
    texts = trigger["fi"] if lang == "fi" else trigger

    def fill(template: str) -> str:
        def value(m: re.Match[str]) -> str:
            at: Any = found
            for part in m.group(1).split("."):
                at = at.get(part) if isinstance(at, dict) else None
            return "" if at is None else str(at)

        return _TEMPLATE.sub(value, template)

    return fill(texts["title"]), fill(texts["body"])
