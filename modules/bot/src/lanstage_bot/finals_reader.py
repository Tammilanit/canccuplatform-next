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

from . import enabled, finals_news, finals_view
from .deps import Deps
from .finals_app import FinalsError
from .finals_connection import PROVIDER
from .finals_settings import screens
from .providers import opened

log = logging.getLogger("lanstage_bot.finals_reader")

BUSY = timedelta(seconds=30)
QUIET = timedelta(minutes=5)
CLAIM = timedelta(minutes=1)
TICK_SECONDS = 5.0
FLAG = "finals.enabled"


def on(ctx: Any) -> bool:
    """Finals at this event: the event live or ended but not archived, the bot and Finals on."""
    flags = ctx["flags"]
    return enabled.serving(ctx) and flags.get(FLAG, True) is not False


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
            "SELECT c.address, c.revision, c.tested_at, k.secret, s.view, s.marks, s.answered_at"
            " FROM bot_finals_connections c"
            " LEFT JOIN bot_provider_secrets k ON k.provider = $1"
            " LEFT JOIN bot_finals_state s ON true",
            PROVIDER,
        )


async def _unchanged(conn: Any, stamp: tuple[Any, Any]) -> bool:
    row = await conn.fetchrow("SELECT revision, tested_at FROM bot_finals_connections FOR SHARE")
    return row is not None and (row["revision"], row["tested_at"]) == stamp


async def read(d: Deps, tenant: str) -> None:
    """One read of one event's app, its news told and its state kept."""
    ctx = await d.tenants.by_id(tenant)
    row = None if ctx is None else await _connection(d, tenant)
    if ctx is None or row is None:
        async with d.db.platform() as conn:
            await conn.execute("DELETE FROM bot_finals_routes WHERE tenant_id = $1", tenant)
        return
    if not on(ctx):
        await _next(d, tenant, QUIET)
        return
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
        return
    marks = {} if raw is None else finals_view.marks(raw, key)
    first = row["answered_at"] is None
    # JSON null after a new key (finals_connection.py): the old digests would all look changed.
    seen = None if first else json.loads(row["marks"])
    played = seen is not None and finals_view.active_changed(seen, marks)
    minutes = (await screens(d, tenant))["champions_minutes"]
    now = d.now()
    async with d.db.tenant(tenant) as conn:
        if not await _unchanged(conn, stamp):
            return  # another connection was saved meanwhile: its own first read keeps its state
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
        for news_key, kind, data in [] if v is None else finals_news.news(v):
            assert v is not None
            told = await conn.fetchval(
                "INSERT INTO bot_finals_told (news_key, told_at) VALUES ($1, $2)"
                " ON CONFLICT DO NOTHING RETURNING news_key",
                news_key,
                now,
            )
            if told is None:
                continue
            fresh = kind == "champions" and finals_news.fresh_champions(v, now, minutes)
            if first and not fresh:
                continue  # old news of a newly connected app: kept as told, never told
            await d.outbox.add(conn, finals_news.PREFIX + kind, data, version=1)
    await d.outbox.flush(tenant)
    await _next(d, tenant, BUSY if _open(v) else QUIET)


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
        try:
            await read(d, tenant)
        except Exception:
            log.exception("the Finals read of %s failed", tenant)


async def run(d: Deps) -> None:
    while True:
        try:
            await tick(d)
        except Exception:
            log.exception("the Finals reader's tick failed")
        await asyncio.sleep(TICK_SECONDS)
