"""The alert store in Postgres (migrations/011_alerts.sql): an event's rows inside the kit's
tenant transaction as `lanstage_admin_app` (RLS), the platform's in the global tables."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import date, datetime
from typing import Any

import asyncpg
from lanstage_kit import tenant_transaction

from .alert_rules import Fact, Incident, Mute
from .alert_store import Scope, fact_json, fact_of, incident_body, incident_of
from .db import APP_ROLE


def _tables(scope: Scope) -> tuple[str, str]:
    """(incidents, mutes) of the scope."""
    if scope is None:
        return "admin_platform_incidents", "admin_platform_mutes"
    return "admin_incidents", "admin_alert_mutes"


class PgAlertStore:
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

    async def _mark(self, conn: Any, scope: Scope) -> None:
        if scope is not None:
            await conn.execute(
                "INSERT INTO admin_alert_tenants (tenant_id) VALUES ($1) ON CONFLICT DO NOTHING",
                scope,
            )

    async def facts(self, scope: Scope) -> dict[str, Fact]:
        if scope is None:
            return {}  # the platform's facts are the parts, checked again every 10 s
        async with self._conn(scope) as conn:
            rows = await conn.fetch("SELECT body FROM admin_alert_facts")
        return {f.subject: f for f in (fact_of(json.loads(r["body"])) for r in rows)}

    async def put_fact(self, scope: Scope, fact: Fact) -> None:
        if scope is None:
            raise ValueError("the platform keeps no facts")
        async with self._conn(scope) as conn:
            await conn.execute(
                "INSERT INTO admin_alert_facts (subject, body) VALUES ($1, $2::jsonb)"
                " ON CONFLICT (tenant_id, subject) DO UPDATE SET body = EXCLUDED.body",
                fact.subject,
                json.dumps(fact_json(fact)),
            )
            await self._mark(conn, scope)

    async def drop_fact(self, scope: Scope, subject: str) -> None:
        if scope is None:
            return
        async with self._conn(scope) as conn:
            await conn.execute("DELETE FROM admin_alert_facts WHERE subject = $1", subject)

    async def _select(self, scope: Scope, where: str, *args: Any) -> list[Incident]:
        table, _ = _tables(scope)
        async with self._conn(scope) as conn:
            rows = await conn.fetch(
                f"SELECT id, subject, kind, opened_at, closed_at, body FROM {table} {where}", *args
            )
        return [incident_of(dict(r), json.loads(r["body"])) for r in rows]

    async def open_incidents(self, scope: Scope) -> dict[str, Incident]:
        found = await self._select(scope, "WHERE closed_at IS NULL")
        return {i.subject: i for i in found}

    async def save(self, scope: Scope, incidents: list[Incident]) -> set[str]:
        if not incidents:
            return set()
        table, _ = _tables(scope)
        conflict = "(id)" if scope is None else "(tenant_id, id)"
        saved = set()
        async with self._conn(scope) as conn:
            for inc in incidents:
                status = await conn.execute(
                    f"INSERT INTO {table} (id, subject, kind, opened_at, closed_at, body)"
                    " VALUES ($1, $2, $3, $4, $5, $6::jsonb)"
                    f" ON CONFLICT {conflict} DO UPDATE SET kind = EXCLUDED.kind,"
                    " closed_at = EXCLUDED.closed_at, body = EXCLUDED.body"
                    f" WHERE COALESCE(({table}.body->>'rev')::int, 0) = $7",
                    inc.id,
                    inc.subject,
                    inc.kind,
                    inc.opened_at,
                    inc.closed_at,
                    json.dumps(incident_body(inc) | {"rev": inc.rev + 1}),
                    inc.rev,
                )
                if status.endswith(" 1"):
                    saved.add(inc.id)
            await self._mark(conn, scope)
        return saved

    async def incident(self, scope: Scope, incident_id: str) -> Incident | None:
        found = await self._select(scope, "WHERE id = $1", incident_id)
        return found[0] if found else None

    async def pending(self, scope: Scope) -> list[Incident]:
        return await self._select(
            scope,
            "WHERE jsonb_array_length(COALESCE(body->'outbox', '[]'::jsonb)) > 0"
            " ORDER BY opened_at",
        )

    async def sent(self, scope: Scope, incident_id: str, event_ids: list[str]) -> None:
        # In SQL, not a read and a write back: an ack saved meanwhile keeps its own change.
        table, _ = _tables(scope)
        async with self._conn(scope) as conn:
            await conn.execute(
                f"UPDATE {table} SET body = jsonb_set(body, '{{outbox}}', COALESCE("
                " (SELECT jsonb_agg(e ORDER BY n)"
                "  FROM jsonb_array_elements(body->'outbox') WITH ORDINALITY AS q(e, n)"
                "  WHERE NOT (e->>'id' = ANY($2::text[]))), '[]'::jsonb))"
                " WHERE id = $1",
                incident_id,
                event_ids,
            )

    async def incidents(
        self,
        scope: Scope,
        *,
        closed: bool | None,
        before: datetime | None,
        limit: int,
        kinds: tuple[str, ...] = (),
        before_id: str | None = None,
    ) -> list[Incident]:
        state = {True: "closed_at IS NOT NULL", False: "closed_at IS NULL", None: "true"}[closed]
        return await self._select(
            scope,
            f"WHERE {state} AND ($1::timestamptz IS NULL OR opened_at < $1"
            " OR (opened_at = $1 AND id < $4::text))"
            " AND (cardinality($3::text[]) = 0 OR kind = ANY($3::text[]))"
            " ORDER BY opened_at DESC, id DESC LIMIT $2",
            before,
            limit,
            list(kinds),
            before_id,
        )

    async def mutes(self, scope: Scope, now: datetime) -> dict[str, Mute]:
        _, table = _tables(scope)
        async with self._conn(scope) as conn:
            rows = await conn.fetch(
                f"SELECT subject, until, actor_user_id, note FROM {table} WHERE until > $1", now
            )
        return {r["subject"]: Mute(r["until"], r["actor_user_id"], r["note"]) for r in rows}

    async def set_mute(self, scope: Scope, subject: str, mute: Mute | None) -> None:
        _, table = _tables(scope)
        conflict = "(subject)" if scope is None else "(tenant_id, subject)"
        async with self._conn(scope) as conn:
            if mute is None:
                await conn.execute(f"DELETE FROM {table} WHERE subject = $1", subject)
                return
            await conn.execute(
                f"INSERT INTO {table} (subject, until, actor_user_id, note)"
                f" VALUES ($1, $2, $3, $4) ON CONFLICT {conflict} DO UPDATE"
                " SET until = EXCLUDED.until, actor_user_id = EXCLUDED.actor_user_id,"
                " note = EXCLUDED.note",
                subject,
                mute.until,
                mute.by,
                mute.note,
            )

    async def alert_tenants(self) -> list[str]:
        async with self._conn(None) as conn:
            rows = await conn.fetch("SELECT tenant_id FROM admin_alert_tenants ORDER BY tenant_id")
        return [r["tenant_id"] for r in rows]

    async def alerts_until(self) -> tuple[date, str | None] | None:
        async with self._conn(None) as conn:
            row = await conn.fetchrow(
                "SELECT alerts_until, actor_user_id FROM admin_platform_alerts"
            )
        return None if row is None else (row["alerts_until"], row["actor_user_id"])

    async def set_alerts_until(self, day: date | None, actor: str, now: datetime) -> None:
        async with self._conn(None) as conn:
            if day is None:
                await conn.execute("DELETE FROM admin_platform_alerts")
                return
            await conn.execute(
                "INSERT INTO admin_platform_alerts (alerts_until, actor_user_id, set_at)"
                " VALUES ($1, $2, $3) ON CONFLICT (only_row) DO UPDATE SET"
                " alerts_until = EXCLUDED.alerts_until, actor_user_id = EXCLUDED.actor_user_id,"
                " set_at = EXCLUDED.set_at",
                day,
                actor,
                now,
            )

    async def forget_tenant(self, tenant: str) -> None:
        async with self._conn(tenant) as conn:
            for table in (
                "admin_incidents",
                "admin_alert_facts",
                "admin_alert_mutes",
                "admin_alert_deliveries",
                "admin_alert_webhooks",
            ):
                await conn.execute(f"DELETE FROM {table}")
        async with self._conn(None) as conn:
            await conn.execute("DELETE FROM admin_alert_tenants WHERE tenant_id = $1", tenant)

    async def sweep_platform(self, before: datetime) -> int:
        async with self._conn(None) as conn:
            done: str = await conn.execute(
                "DELETE FROM admin_platform_incidents"
                " WHERE closed_at IS NOT NULL AND closed_at < $1",
                before,
            )
            await conn.execute(
                "DELETE FROM admin_platform_alert_deliveries WHERE created_at < $1", before
            )
        return int(done.split()[-1])
