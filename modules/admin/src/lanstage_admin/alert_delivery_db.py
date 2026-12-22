"""Deliveries and the event's alert webhook in Postgres (migrations/012_alert_delivery.sql): an
event's rows inside the kit's tenant transaction (RLS), the platform's deliveries in their global
table. A claim and the webhook's take are each one conditional UPDATE, so the bot and the webhook
never both send one event."""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any

import asyncpg

from .alert_db import PgAlertStore
from .alert_delivery import CLAIMABLE, WAIT, Delivery
from .alert_store import Scope
from .alert_webhook_store import Kept

COLUMNS = (
    "event_id, incident_id, type, data, created_at, state, next_at, sent_at, how, message_id, count"
)


def _table(scope: Scope) -> str:
    return "admin_platform_alert_deliveries" if scope is None else "admin_alert_deliveries"


def _row(r: Any) -> Delivery:
    return Delivery(**{**dict(r), "data": json.loads(r["data"])})


class _Scoped:
    """The alert store's connections: an event's in its tenant transaction, the platform's."""

    def __init__(self, pool: asyncpg.Pool) -> None:
        self._conn = PgAlertStore(pool)._conn


class PgDeliveryStore(_Scoped):
    async def add(self, scope: Scope, rows: list[Delivery]) -> None:
        async with self._conn(scope) as conn:
            await conn.executemany(
                f"INSERT INTO {_table(scope)} (event_id, incident_id, type, data, created_at)"
                " VALUES ($1, $2, $3, $4::jsonb, $5) ON CONFLICT DO NOTHING",
                [
                    (r.event_id, r.incident_id, r.type, json.dumps(r.data), r.created_at)
                    for r in rows
                ],
            )

    async def claim(self, scope: Scope, event_id: str) -> bool | None:
        async with self._conn(scope) as conn:
            state = await conn.fetchval(
                f"SELECT state FROM {_table(scope)} WHERE event_id = $1 FOR UPDATE", event_id
            )
            if state is None:
                return None
            if state in CLAIMABLE:
                await conn.execute(
                    f"UPDATE {_table(scope)} SET state = 'bot', next_at = NULL WHERE event_id = $1",
                    event_id,
                )
                return True
        return bool(state == "bot")

    async def release(self, scope: Scope, event_id: str, now: datetime) -> None:
        async with self._conn(scope) as conn:
            await conn.execute(
                f"UPDATE {_table(scope)} SET state = 'failed', next_at = $2"
                " WHERE event_id = $1 AND state = 'bot'",
                event_id,
                now,
            )

    async def due(self, scope: Scope, now: datetime) -> list[Delivery]:
        async with self._conn(scope) as conn:
            rows = await conn.fetch(
                f"SELECT {COLUMNS} FROM {_table(scope)}"
                " WHERE (state = 'waiting' AND created_at <= $1)"
                " OR (state = 'failed' AND next_at <= $2) ORDER BY created_at, event_id",
                now - WAIT,
                now,
            )
        return [_row(r) for r in rows]

    async def take(self, scope: Scope, row: Delivery) -> bool:
        async with self._conn(scope) as conn:
            done: str = await conn.execute(
                f"UPDATE {_table(scope)} SET state = 'webhook' WHERE event_id = $1 AND state = $2",
                row.event_id,
                row.state,
            )
        return done.endswith(" 1")

    async def save(self, scope: Scope, row: Delivery) -> None:
        async with self._conn(scope) as conn:
            await conn.execute(
                f"UPDATE {_table(scope)} SET state = $2, next_at = $3, sent_at = $4, how = $5,"
                " message_id = $6, count = $7 WHERE event_id = $1",
                row.event_id,
                row.state,
                row.next_at,
                row.sent_at,
                row.how,
                row.message_id,
                row.count,
            )

    async def newest(self, scope: Scope, incident_ids: list[str]) -> dict[str, Delivery]:
        async with self._conn(scope) as conn:
            rows = await conn.fetch(
                f"SELECT DISTINCT ON (incident_id) {COLUMNS} FROM {_table(scope)}"
                " WHERE incident_id = ANY($1) ORDER BY incident_id, created_at DESC, event_id DESC",
                incident_ids,
            )
        return {r["incident_id"]: _row(r) for r in rows}

    async def message_of(self, scope: Scope, incident_id: str) -> str | None:
        async with self._conn(scope) as conn:
            found: str | None = await conn.fetchval(
                f"SELECT message_id FROM {_table(scope)} WHERE incident_id = $1"
                " AND how IN ('post', 'edit') AND message_id IS NOT NULL"
                " ORDER BY created_at DESC, event_id DESC LIMIT 1",
                incident_id,
            )
        return found

    async def sent_since(self, scope: Scope, since: datetime) -> list[Delivery]:
        async with self._conn(scope) as conn:
            rows = await conn.fetch(
                f"SELECT {COLUMNS} FROM {_table(scope)}"
                " WHERE state = 'webhook' AND sent_at >= $1 ORDER BY sent_at",
                since,
            )
        return [_row(r) for r in rows]


class PgWebhookStore(_Scoped):
    async def get(self, tenant: str) -> Kept | None:
        async with self._conn(tenant) as conn:
            r = await conn.fetchrow(
                "SELECT sealed, last4, set_by, set_at FROM admin_alert_webhooks"
            )
        return None if r is None else Kept(**dict(r))

    async def put(self, tenant: str, kept: Kept) -> None:
        async with self._conn(tenant) as conn:
            await conn.execute(
                "INSERT INTO admin_alert_webhooks (sealed, last4, set_by, set_at)"
                " VALUES ($1, $2, $3, $4) ON CONFLICT (tenant_id) DO UPDATE SET"
                " sealed = EXCLUDED.sealed, last4 = EXCLUDED.last4, set_by = EXCLUDED.set_by,"
                " set_at = EXCLUDED.set_at",
                kept.sealed,
                kept.last4,
                kept.set_by,
                kept.set_at,
            )

    async def clear(self, tenant: str) -> None:
        async with self._conn(tenant) as conn:
            await conn.execute("DELETE FROM admin_alert_webhooks")
