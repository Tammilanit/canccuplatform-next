"""The fix store in Postgres (migrations/012_fixes.sql): an event's rows inside the kit's tenant
transaction as `lanstage_admin_app` (RLS), the platform's in the global tables."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any

import asyncpg
from lanstage_kit import tenant_transaction

from .alert_store import Scope
from .db import APP_ROLE
from .fix_rules import Track
from .fix_store import STALE_DETAIL, TRIES, FixRow, track_json, track_of

COLUMNS = "id, at, rule, subject, action, actor_user_id, result, body"


def _tables(scope: Scope) -> tuple[str, str]:
    if scope is None:
        return "admin_platform_fixes", "admin_platform_fix_tracks"
    return "admin_fixes", "admin_fix_tracks"


def _row(r: Any) -> FixRow:
    body = json.loads(r["body"])
    return FixRow(
        r["id"],
        r["at"],
        r["subject"],
        str(body.get("name") or r["subject"]),
        r["action"],
        r["result"],
        r["rule"],
        r["actor_user_id"],
        str(body.get("detail") or ""),
    )


class PgFixStore:
    def __init__(self, pool: asyncpg.Pool) -> None:
        self.pool = pool

    @asynccontextmanager
    async def _conn(self, scope: Scope) -> AsyncIterator[Any]:
        async with self.pool.acquire() as conn:
            if scope is None:
                async with conn.transaction():
                    await conn.execute(f"SET LOCAL ROLE {APP_ROLE}")
                    yield conn
            else:
                async with tenant_transaction(conn, scope):
                    await conn.execute(f"SET LOCAL ROLE {APP_ROLE}")
                    yield conn

    async def add(self, scope: Scope, row: FixRow) -> None:
        table, _ = _tables(scope)
        async with self._conn(scope) as conn:
            await conn.execute(
                f"INSERT INTO {table} ({COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)",
                row.id,
                row.at,
                row.rule,
                row.subject,
                row.action,
                row.actor_user_id,
                row.result,
                json.dumps({"name": row.name, "detail": row.detail}),
            )
            if scope is not None:
                # The engine and the Fixes page find the events with fixes as they find those
                # with alerts.
                await conn.execute(
                    "INSERT INTO admin_alert_tenants (tenant_id) VALUES ($1)"
                    " ON CONFLICT DO NOTHING",
                    scope,
                )

    async def finish(self, scope: Scope, fix_id: str, result: str, detail: str) -> None:
        table, _ = _tables(scope)
        async with self._conn(scope) as conn:
            await conn.execute(
                f"UPDATE {table} SET result = $2,"
                " body = jsonb_set(body, '{detail}', to_jsonb($3::text)) WHERE id = $1",
                fix_id,
                result,
                detail,
            )

    async def log(self, scope: Scope, since: datetime) -> list[FixRow]:
        table, _ = _tables(scope)
        async with self._conn(scope) as conn:
            rows = await conn.fetch(
                f"SELECT {COLUMNS} FROM {table} WHERE at >= $1 ORDER BY at DESC, id DESC", since
            )
        return [_row(r) for r in rows]

    async def runs(self, scope: Scope, rule: str, subject: str, since: datetime) -> list[datetime]:
        table, _ = _tables(scope)
        async with self._conn(scope) as conn:
            rows = await conn.fetch(
                f"SELECT at FROM {table} WHERE rule = $1 AND subject = $2 AND at >= $3"
                " AND result = ANY($4::text[])",
                rule,
                subject,
                since,
                list(TRIES),
            )
        return [r["at"] for r in rows]

    async def tracks(self, scope: Scope) -> dict[tuple[str, str], Track]:
        _, table = _tables(scope)
        async with self._conn(scope) as conn:
            rows = await conn.fetch(f"SELECT rule, subject, body FROM {table}")
        return {(r["rule"], r["subject"]): track_of(json.loads(r["body"])) for r in rows}

    async def save_track(self, scope: Scope, rule: str, subject: str, track: Track) -> None:
        _, table = _tables(scope)
        async with self._conn(scope) as conn:
            if track == Track():
                await conn.execute(
                    f"DELETE FROM {table} WHERE rule = $1 AND subject = $2", rule, subject
                )
                return
            key = "(tenant_id, rule, subject)" if scope is not None else "(rule, subject)"
            await conn.execute(
                f"INSERT INTO {table} (rule, subject, body) VALUES ($1, $2, $3::jsonb)"
                f" ON CONFLICT {key} DO UPDATE SET body = EXCLUDED.body",
                rule,
                subject,
                json.dumps(track_json(track)),
            )

    async def switches(self) -> dict[str, bool]:
        async with self._conn(None) as conn:
            rows = await conn.fetch("SELECT key, is_on FROM admin_platform_fix_switches")
        return {r["key"]: r["is_on"] for r in rows}

    async def set_switch(self, key: str, on: bool, actor: str, now: datetime) -> None:
        async with self._conn(None) as conn:
            await conn.execute(
                "INSERT INTO admin_platform_fix_switches (key, is_on, actor_user_id, set_at)"
                " VALUES ($1, $2, $3, $4) ON CONFLICT (key) DO UPDATE SET is_on = EXCLUDED.is_on,"
                " actor_user_id = EXCLUDED.actor_user_id, set_at = EXCLUDED.set_at",
                key,
                on,
                actor,
                now,
            )

    async def forget_tenant(self, tenant: str) -> None:
        async with self._conn(tenant) as conn:
            for table in ("admin_fixes", "admin_fix_tracks"):
                await conn.execute(f"DELETE FROM {table}")

    async def close_stale(self, scope: Scope, before: datetime) -> int:
        table, _ = _tables(scope)
        async with self._conn(scope) as conn:
            done: str = await conn.execute(
                f"UPDATE {table} SET result = 'failed',"
                " body = jsonb_set(body, '{detail}', to_jsonb($2::text))"
                " WHERE result = 'running' AND at < $1",
                before,
                STALE_DETAIL,
            )
        return int(done.split()[-1])

    async def sweep_platform(self, before: datetime) -> int:
        async with self._conn(None) as conn:
            done: str = await conn.execute("DELETE FROM admin_platform_fixes WHERE at < $1", before)
        return int(done.split()[-1])
