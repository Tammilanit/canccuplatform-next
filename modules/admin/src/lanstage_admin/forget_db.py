"""A deleted event's rows and a deleted person's traces in admin's Postgres (#1529;
contracts/tenants.md, Deleting a tenant and Deleting a user). The alert engine's and the fixes'
rows of a deleted event go through their own stores (`forget_tenant`), and a person's account,
role and sessions through the auth store (`forget_user`); this file holds the rest.
tests/test_forget.py holds these lists to every table and column the migrations make."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator, Iterable
from contextlib import asynccontextmanager
from typing import Any

import asyncpg
from lanstage_kit import tenant_transaction

from .db import APP_ROLE

# The acting tokens are a global table that names its tenant; the rest are under RLS.
EVENT_TABLES = (
    "admin_tenant_settings",
    "admin_tenant_profile",
    "admin_tenant_settings_changes",
    "admin_tenant_profile_history",
    "admin_acting_tokens",
    "admin_ready_reminders",
)

# Who did something. The row stays without them (migrations/014_forget.sql): a history line
# keeps what happened and when, a mute, a webhook, the alerts day and a switch keep working.
EVENT_WHO = (
    ("admin_tenant_settings_changes", "actor_user_id"),
    ("admin_tenant_profile_history", "actor_user_id"),
    ("admin_tenant_profile", "loaded_by"),
    ("admin_alert_mutes", "actor_user_id"),
    ("admin_alert_webhooks", "set_by"),
    ("admin_fixes", "actor_user_id"),
)
PLATFORM_WHO = (
    ("admin_platform_mutes", "actor_user_id"),
    ("admin_platform_alerts", "actor_user_id"),
    ("admin_platform_fixes", "actor_user_id"),
    ("admin_platform_fix_switches", "actor_user_id"),
)

# Every jsonb document, since any may carry a user id: an incident's ack, its timeline and its
# queued events do, and so does a kept event's data.
EVENT_DOCUMENTS = (
    ("admin_tenant_settings", "values"),
    ("admin_tenant_profile", "document"),
    ("admin_tenant_settings_changes", "changes"),
    ("admin_incidents", "body"),
    ("admin_alert_facts", "body"),
    ("admin_alert_deliveries", "data"),
    ("admin_fixes", "body"),
    ("admin_fix_tracks", "body"),
    # A reminder names what is left, never a person; listed so the guard holds every document.
    ("admin_ready_reminders", "event"),
)
PLATFORM_DOCUMENTS = (
    ("admin_platform_incidents", "body"),
    ("admin_platform_alert_deliveries", "data"),
    ("admin_platform_fixes", "body"),
    ("admin_platform_fix_tracks", "body"),
)
# An incident is saved only over the `rev` it was read at (AlertStore.save): one saved here moves
# on, so an engine round that read it before can't write the person back.
REVVED = {"admin_incidents", "admin_platform_incidents"}


def without(value: Any, person: str) -> Any:
    """`value` with `person` taken out wherever it is a whole value or a key: a dict loses that
    entry, a list that item. An incident without `acked_by` reads as not acked by anyone."""
    if isinstance(value, dict):
        return {k: without(v, person) for k, v in value.items() if person not in (k, v)}
    if isinstance(value, list):
        return [without(v, person) for v in value if v != person]
    return value


async def _scrub(conn: Any, table: str, column: str, person: str) -> None:
    # The quoted id matches it only as a whole JSON string; FOR UPDATE holds each row until the
    # transaction ends, so no save lands between the read and the write.
    rows = await conn.fetch(
        f"SELECT ctid AS at, {column}::text AS doc FROM {table}"
        f" WHERE strpos({column}::text, $1) > 0 FOR UPDATE",
        json.dumps(person),
    )
    for row in rows:
        doc = without(json.loads(row["doc"]), person)
        if table in REVVED:
            doc["rev"] = int(doc.get("rev") or 0) + 1
        await conn.execute(
            f"UPDATE {table} SET {column} = $1::jsonb WHERE ctid = $2",
            json.dumps(doc),
            row["at"],
        )


class PgForget:
    def __init__(self, pool: asyncpg.Pool) -> None:
        self.pool = pool

    @asynccontextmanager
    async def _conn(self, scope: str | None) -> AsyncIterator[Any]:
        async with self.pool.acquire() as conn:
            if scope is None:
                async with conn.transaction():
                    await conn.execute(f"SET LOCAL ROLE {APP_ROLE}")
                    yield conn
            else:
                async with tenant_transaction(conn, scope):
                    await conn.execute(f"SET LOCAL ROLE {APP_ROLE}")
                    yield conn

    async def forget_tenant(self, tenant: str) -> None:
        async with self._conn(tenant) as conn:
            for table in EVENT_TABLES:
                await conn.execute(f"DELETE FROM {table} WHERE tenant_id = $1", tenant)

    async def forget_person(
        self, person: str, tenants: Iterable[str], *, platform: bool = True
    ) -> None:
        """The platform's rows (with `platform`), then each event's, one transaction each."""
        scopes: list[tuple[str | None, Any, Any]] = (
            [(None, PLATFORM_WHO, PLATFORM_DOCUMENTS)] if platform else []
        )
        scopes += [(t, EVENT_WHO, EVENT_DOCUMENTS) for t in tenants]
        for scope, who, documents in scopes:
            async with self._conn(scope) as conn:
                for table, column in who:
                    await conn.execute(
                        f"UPDATE {table} SET {column} = NULL WHERE {column} = $1", person
                    )
                for table, column in documents:
                    await _scrub(conn, table, column, person)
