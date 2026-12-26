"""Rows naming an event or a person in every admin table, for tests/test_forget.py."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any

T0 = datetime(2026, 12, 23, 18, 0, tzinfo=UTC)
# Admin's own ids are a UUID with hyphens (auth_db.new_user_id).
GONE = "u_0f6c1d52-9a7e-4b1e-8f3a-5d2c6b7e8a90"
KEPT = "u_7d1e2f30-1b2c-4d5e-9f60-718293a4b5c6"


def incident(person: str) -> str:
    return json.dumps(
        {
            "state": "open",
            "name": "Screen 1",
            "audience": "event",
            "acked_at": T0.isoformat(),
            "acked_by": person,
            "ack_note": "on it",
            "timeline": [
                {"at": T0.isoformat(), "what": "opened"},
                {"at": T0.isoformat(), "what": "acked", "actor_user_id": person, "note": "on it"},
            ],
            "outbox": [
                {"id": "e1", "type": "admin.alert.acked", "data": {"actor_user_id": person}}
            ],
            "rev": 3,
        }
    )


async def seed_event(conn: Any, tenant: str, person: str) -> None:
    """A row of `tenant` in every admin table with event rows, `person` wherever one is named."""
    await conn.execute(
        "INSERT INTO admin_tenant_settings (tenant_id, module, settings_version, values)"
        " VALUES ($1, 'admin', 1, '{}')",
        tenant,
    )
    await conn.execute(
        "INSERT INTO admin_tenant_profile (tenant_id, document, loaded_at, loaded_by)"
        " VALUES ($1, '{}', $2, $3)",
        tenant,
        T0,
        person,
    )
    await conn.execute(
        "INSERT INTO admin_tenant_settings_changes (tenant_id, module, changes, actor_user_id)"
        " VALUES ($1, 'admin', '{\"language\": \"fi\"}', $2)",
        tenant,
        person,
    )
    await conn.execute(
        "INSERT INTO admin_tenant_profile_history (tenant_id, what, profile_name, actor_user_id)"
        " VALUES ($1, 'saved', 'Demo Event', $2)",
        tenant,
        person,
    )
    await conn.execute(
        "INSERT INTO admin_incidents (tenant_id, id, subject, kind, opened_at, body)"
        " VALUES ($1, 'inc1', 'screen:s1', 'screen_offline', $2, $3::jsonb)",
        tenant,
        T0,
        incident(person),
    )
    await conn.execute(
        "INSERT INTO admin_alert_facts (tenant_id, subject, body) VALUES ($1, 'screen:s1', '{}')",
        tenant,
    )
    await conn.execute(
        "INSERT INTO admin_alert_mutes (tenant_id, subject, until, actor_user_id)"
        " VALUES ($1, 'screen:s1', $2, $3)",
        tenant,
        T0,
        person,
    )
    await conn.execute("INSERT INTO admin_alert_tenants (tenant_id) VALUES ($1)", tenant)
    await conn.execute(
        "INSERT INTO admin_alert_deliveries (tenant_id, event_id, incident_id, type, data,"
        " created_at) VALUES ($1, 'e1', 'inc1', 'admin.alert.acked', $2::jsonb, $3)",
        tenant,
        json.dumps({"actor_user_id": person, "note": "on it"}),
        T0,
    )
    await conn.execute(
        "INSERT INTO admin_alert_webhooks (tenant_id, sealed, last4, set_by, set_at)"
        " VALUES ($1, 'sealed', 'abcd', $2, $3)",
        tenant,
        person,
        T0,
    )
    await conn.execute(
        "INSERT INTO admin_fixes (tenant_id, id, at, subject, action, actor_user_id, result, body)"
        " VALUES ($1, 'fix1', $2, 'screen:s1', 'reload', $3, 'done', '{}')",
        tenant,
        T0,
        person,
    )
    await conn.execute(
        "INSERT INTO admin_fix_tracks (tenant_id, rule, subject, body)"
        " VALUES ($1, 'reload', 'screen:s1', '{}')",
        tenant,
    )
    await conn.execute(
        "INSERT INTO admin_acting_tokens (token_hash, tenant_id, user_id, module, created_at,"
        " expires_at) VALUES ($1, $2, $3, 'pizza', $4, $4)",
        f"hash-{tenant}-{person}",
        tenant,
        person,
        T0,
    )
    await conn.execute(
        "INSERT INTO admin_ready_reminders (tenant_id, doors_at, reminder, due_at, event)"
        " VALUES ($1, $2, 'week', $2, '{}')",
        tenant,
        T0,
    )


async def seed_person(conn: Any, person: str, granted_by: str | None) -> None:
    """`person` signed in, holds a role, and named in every platform table that names people."""
    await conn.execute(
        "INSERT INTO admin_users (id, discord_id, name, created_at) VALUES ($1, $2, $3, $4)",
        person,
        f"discord-{person}",
        f"Name of {person}",
        T0,
    )
    await conn.execute(
        "INSERT INTO admin_roles (user_id, role, granted_at, granted_by)"
        " VALUES ($1, 'admin', $2, $3)",
        person,
        T0,
        granted_by,
    )
    await conn.execute(
        "INSERT INTO admin_sessions (id_hash, user_id, created_at, last_seen_at, expires_at)"
        " VALUES ($1, $2, $3, $3, $3)",
        f"session-{person}",
        person,
        T0,
    )
    await conn.execute(
        "INSERT INTO admin_dev_grants (user_id, run_id, rights, granted_at)"
        " VALUES ($1, 'run1', '{}', $2)",
        person,
        T0,
    )


async def seed_platform(conn: Any, person: str) -> None:
    await conn.execute(
        "INSERT INTO admin_first_run (code_hash, created_at, used_at, used_by)"
        " VALUES ('code', $1, $1, $2)",
        T0,
        person,
    )
    await conn.execute(
        "INSERT INTO admin_platform_incidents (id, subject, kind, opened_at, body)"
        " VALUES ('pinc1', 'part:screen', 'part_down', $1, $2::jsonb)",
        T0,
        incident(person),
    )
    await conn.execute(
        "INSERT INTO admin_platform_mutes (subject, until, actor_user_id)"
        " VALUES ('part:screen', $1, $2)",
        T0,
        person,
    )
    await conn.execute(
        "INSERT INTO admin_platform_alerts (alerts_until, actor_user_id, set_at)"
        " VALUES ($1, $2, $3)",
        T0.date(),
        person,
        T0,
    )
    await conn.execute(
        "INSERT INTO admin_platform_alert_deliveries (event_id, incident_id, type, data,"
        " created_at) VALUES ('pe1', 'pinc1', 'admin.alert.acked', $1::jsonb, $2)",
        json.dumps({"actor_user_id": person}),
        T0,
    )
    await conn.execute(
        "INSERT INTO admin_platform_fixes (id, at, subject, action, actor_user_id, result, body)"
        " VALUES ('pfix1', $1, 'part:screen', 'restart', $2, 'done', '{}')",
        T0,
        person,
    )
    await conn.execute(
        "INSERT INTO admin_platform_fix_tracks (rule, subject, body)"
        " VALUES ('restart', 'part:screen', '{}')"
    )
    await conn.execute(
        "INSERT INTO admin_platform_fix_switches (key, is_on, actor_user_id, set_at)"
        " VALUES ('restart', true, $1, $2)",
        person,
        T0,
    )
