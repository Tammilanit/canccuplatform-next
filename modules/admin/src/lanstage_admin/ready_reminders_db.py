"""The reminders before the doors open, kept in Postgres (#1602; migrations/015): each event's
rows under its own tenant transaction, as the alert store's."""

from __future__ import annotations

import json
from datetime import datetime

import asyncpg

from .alert_db import PgAlertStore
from .ready_reminders import Kept


class PgReminderStore:
    def __init__(self, pool: asyncpg.Pool) -> None:
        self._conn = PgAlertStore(pool)._conn

    async def has(self, tenant: str, doors_at: datetime, reminder: str) -> bool:
        async with self._conn(tenant) as conn:
            return bool(
                await conn.fetchval(
                    "SELECT EXISTS (SELECT 1 FROM admin_ready_reminders"
                    " WHERE doors_at = $1 AND reminder = $2)",
                    doors_at,
                    reminder,
                )
            )

    async def keep(self, tenant: str, kept: Kept) -> bool:
        async with self._conn(tenant) as conn:
            made = await conn.fetchval(
                "INSERT INTO admin_ready_reminders (doors_at, reminder, due_at, event)"
                " VALUES ($1, $2, $3, $4::jsonb) ON CONFLICT DO NOTHING RETURNING true",
                kept.doors_at,
                kept.reminder,
                kept.due_at,
                json.dumps(kept.event),
            )
        return bool(made)

    async def unsent(self, tenant: str, due_since: datetime) -> list[Kept]:
        async with self._conn(tenant) as conn:
            rows = await conn.fetch(
                "SELECT doors_at, reminder, due_at, event FROM admin_ready_reminders"
                " WHERE sent_at IS NULL AND due_at >= $1 ORDER BY due_at",
                due_since,
            )
        return [
            Kept(r["doors_at"], r["reminder"], r["due_at"], json.loads(r["event"])) for r in rows
        ]

    async def sent(self, tenant: str, doors_at: datetime, reminder: str, at: datetime) -> None:
        async with self._conn(tenant) as conn:
            await conn.execute(
                "UPDATE admin_ready_reminders SET sent_at = $3"
                " WHERE doors_at = $1 AND reminder = $2",
                doors_at,
                reminder,
                at,
            )
