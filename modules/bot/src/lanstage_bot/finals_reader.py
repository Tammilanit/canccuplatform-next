"""The reader (contracts/finals.md, The reader): each connected event's mini tourney read every
30 s while a season is open or running, every 5 minutes otherwise.

One reader per event across restarts and copies of the container: an event's next read is its
row in `bot_finals_routes`, and a container claims a due row by moving it a minute on in one
statement (`FOR UPDATE SKIP LOCKED`), then sets the real next time after the read. A container
that dies mid-read leaves the claim to run out, and another reads a minute later.

Each piece of news is told once: its key goes into `bot_finals_told` in the transaction that adds
its event to the outbox. The first read of a newly connected app tells nothing old (its keys are
written without events), only champions within their time of `finished_at`. While the app does
not answer, or answers nonsense, the last state stays and `failing_since` says since when; the
internal read stops showing it after 10 minutes.

A save of another connection may land during a read. So the read takes the address, the key and
the last state in one statement with the connection's stamp (revision and tested_at: a cleared
and saved again connection starts at revision 1 again), and keeps what it read only while the
stamp is still the same, under a share lock the save's update waits for. Otherwise the new key
could go to the old address, or one app's news be told under the other."""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import timedelta
from typing import Any

from . import (
    finals_calls,
    finals_calls_send,
    finals_crew,
    finals_news,
    finals_posts,
    finals_undo,
    finals_view,
)
from .deps import Deps
from .finals_app import FinalsError
from .finals_connection import PROVIDER
from .finals_settings import on, screens
from .providers import opened

log = logging.getLogger("lanstage_bot.finals_reader")

BUSY = timedelta(seconds=30)
QUIET = timedelta(minutes=5)
CLAIM = timedelta(minutes=1)
# Moments' stale_after for the `finals` class: news from behind a longer outage is told `late`, so
# the screens start no card for it (contracts/finals.md, Events); Discord still gets its posts.
LATE_AFTER = timedelta(minutes=30)
TICK_SECONDS = 5.0


async def claim(d: Deps, limit: int = 20) -> list[str]:
    now = d.now()
    async with d.db.platform() as conn:
        rows = await conn.fetch(
            "UPDATE bot_finals_routes SET due_at = $2 WHERE tenant_id IN ("
            " SELECT tenant_id FROM bot_finals_routes WHERE due_at <= $1 ORDER BY due_at"
            " LIMIT $3 FOR UPDATE SKIP LOCKED) RETURNING tenant_id",
            now,
            now + CLAIM,
            limit,
        )
    return [r["tenant_id"] for r in rows]


async def _next(d: Deps, tenant: str, after: timedelta) -> None:
    async with d.db.platform() as conn:
        await conn.execute(
            "UPDATE bot_finals_routes SET due_at = $2 WHERE tenant_id = $1", tenant, d.now() + after
        )


def _open(v: dict[str, Any] | None) -> bool:
    return v is not None and v["season"]["state"] in ("register", "active")


async def _connection(d: Deps, tenant: str) -> Any:
    async with d.db.tenant(tenant) as conn:
        return await conn.fetchrow(
            "SELECT c.address, c.revision, c.tested_at, k.secret, s.view, s.marks, s.answered_at,"
            " s.crew, s.calls, s.failing_since"
            " FROM bot_finals_connections c"
            " LEFT JOIN bot_provider_secrets k ON k.provider = $1"
            " LEFT JOIN bot_finals_state s ON true",
            PROVIDER,
        )


async def _unchanged(conn: Any, stamp: tuple[Any, Any]) -> bool:
    row = await conn.fetchrow("SELECT revision, tested_at FROM bot_finals_connections FOR SHARE")
    return row is not None and (row["revision"], row["tested_at"]) == stamp


async def read(d: Deps, tenant: str) -> list[tuple[str, str]] | None:
    """One read of one event's app, its news told and its state kept; the players read's answer
    when it asked, for the match messages' send (never kept)."""
    ctx = await d.tenants.by_id(tenant)
    row = None if ctx is None else await _connection(d, tenant)
    if ctx is None or row is None:
        async with d.db.platform() as conn:
            await conn.execute("DELETE FROM bot_finals_routes WHERE tenant_id = $1", tenant)
        return None
    if not on(ctx):
        async with d.db.tenant(tenant) as conn:  # archived, say: no player is kept
            await conn.execute("DELETE FROM bot_finals_calls")
        await _next(d, tenant, QUIET)
        return None
    stamp = (row["revision"], row["tested_at"])
    before = None if row["view"] is None else json.loads(row["view"])
    key = opened(d, tenant, PROVIDER, row["secret"])
    try:
        if key is None:
            raise FinalsError("auth", "unauthorized")
        also = before["season"]["id"] if before is not None and _open(before) else None
        raw = await d.finals.read(row["address"], key, also)
        v = None if raw is None else finals_view.view(raw)
    except (FinalsError, finals_view.Nonsense) as exc:
        code = exc.code if isinstance(exc, FinalsError) else "nonsense"
        if await _failed(d, tenant, stamp, code):
            await _next(d, tenant, BUSY if _open(before) else QUIET)
        return None
    marks = {} if raw is None else finals_view.marks(raw, key)
    first = row["answered_at"] is None
    # JSON null after a new key (finals_connection.py): the old digests would all look changed.
    seen = None if first else json.loads(row["marks"])
    played = seen is not None and finals_view.active_changed(seen, marks)
    minutes = (await screens(d, tenant))["champions_minutes"]
    now = d.now()
    away = row["failing_since"]
    late = away is not None and now - away >= LATE_AFTER
    memory = {} if row["calls"] is None else json.loads(row["calls"])
    found, memory = await finals_calls.players(d, tenant, (row["address"], key), v, memory, now)
    async with d.db.tenant(tenant) as conn:
        if not await _unchanged(conn, stamp):
            # another connection was saved meanwhile: its own first read keeps its state
            return None
        await conn.execute(
            "INSERT INTO bot_finals_state (view, marks, checked_at, answered_at, last_activity_at)"
            " VALUES ($1::jsonb, $2::jsonb, $3, $3, $4) ON CONFLICT (tenant_id) DO UPDATE SET"
            " view = $1::jsonb, marks = $2::jsonb, checked_at = $3, answered_at = $3,"
            " failing_since = NULL, failure = NULL, last_activity_at = CASE WHEN $5"
            " THEN $3 ELSE bot_finals_state.last_activity_at END",
            None if v is None else json.dumps(v),
            json.dumps(marks),
            now,
            now if played else None,
            played,
        )
        crew = {} if row["crew"] is None else json.loads(row["crew"])
        disputes = [] if raw is None else finals_view.disputes(raw)
        await _tell(d, conn, v, (first, late), minutes, now)
        await _crew(conn, finals_crew.crew(v, disputes, crew, now, first), now)
        await conn.execute("UPDATE bot_finals_state SET calls = $1::jsonb", json.dumps(memory))
        await finals_calls.write(conn, v, found, first, now)
    await d.outbox.flush(tenant)
    await _next(d, tenant, BUSY if _open(v) else QUIET)
    return found


async def _tell(
    d: Deps, conn: Any, v: dict[str, Any] | None, how: tuple[bool, bool], minutes: int, now: Any
) -> None:
    """The news of this read, each told once, with its post; a corrected result first, so what
    it undid is told again as new in the same read. `how`: the app's first read, and the first
    read after it was away for LATE_AFTER or more."""
    first, late = how
    if v is None:
        return
    sid = v["season"]["id"]
    if not first:
        rows = await conn.fetch(
            "SELECT news_key, round, result FROM bot_finals_told WHERE news_key LIKE $1",
            f"s{sid}:%",
        )
        undone = finals_undo.undo(v, finals_undo.told_rows(rows))
        if undone.forget:
            await conn.execute(
                "DELETE FROM bot_finals_told WHERE news_key = ANY($1::text[])", undone.forget
            )
        for data in undone.events:
            await d.outbox.add(conn, finals_news.PREFIX + "result_undone", data, version=1)
        if undone.champions:
            await finals_posts.correcting(conn, f"s{sid}:champions", v["season"], now)
    for news_key, kind, data in finals_news.news(v):
        decided = kind == "match_decided"
        told = await conn.fetchval(
            "INSERT INTO bot_finals_told (news_key, told_at, round, result)"
            " VALUES ($1, $2, $3, $4::jsonb) ON CONFLICT DO NOTHING RETURNING news_key",
            news_key,
            now,
            data["round"]["round"] if decided else None,
            json.dumps(data["match"]["result"]) if decided else None,
        )
        if told is None:
            continue
        fresh = kind == "champions" and finals_news.fresh_champions(v, now, minutes)
        if first and not fresh:
            continue  # old news of a newly connected app: kept as told, never told
        told_data = {**data, "late": True} if late else data
        await d.outbox.add(conn, finals_news.PREFIX + kind, told_data, version=1)
        if kind != "teams_drawn" or v["season"]["state"] == "active":  # not after it ended
            await finals_posts.queue_news(conn, news_key, kind, data, now)


async def _crew(conn: Any, decided: tuple[dict[str, Any], list[Any]], now: Any) -> None:
    memory, messages = decided
    await conn.execute("UPDATE bot_finals_state SET crew = $1::jsonb", json.dumps(memory))
    for key, due, body in messages:
        await finals_posts.queue_crew(conn, key, due, body, now)


async def _failed(d: Deps, tenant: str, stamp: tuple[Any, Any], code: str) -> bool:
    """The failure kept, unless another connection was saved meanwhile (then False)."""
    now = d.now()
    async with d.db.tenant(tenant) as conn:
        if not await _unchanged(conn, stamp):
            return False
        await conn.execute(
            "INSERT INTO bot_finals_state (checked_at, failing_since, failure) VALUES ($1, $1, $2)"
            " ON CONFLICT (tenant_id) DO UPDATE SET checked_at = $1, failure = $2,"
            " failing_since = COALESCE(bot_finals_state.failing_since, $1)",
            now,
            code,
        )
    log.warning("the mini tourney of %s did not answer: %s", tenant, code)
    return True


async def tick(d: Deps) -> None:
    for tenant in await claim(d):
        players = None
        try:
            players = await read(d, tenant)
        except Exception:
            log.exception("the Finals read of %s failed", tenant)
        try:
            await finals_posts.send(d, tenant)  # also while the app is away: what is due
        except Exception:
            log.exception("the Finals posts of %s failed", tenant)
        try:
            await finals_calls_send.send(d, tenant, players)
        except Exception:
            log.exception("the Finals match messages of %s failed", tenant)


async def run(d: Deps) -> None:
    while True:
        try:
            await tick(d)
        except Exception:
            log.exception("the Finals reader's tick failed")
        await asyncio.sleep(TICK_SECONDS)
