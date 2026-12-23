"""A deleted event or person leaves admin (#1529; contracts/tenants.md, Deleting a tenant and
Deleting a user): every admin table, against Postgres.

Runs when LANSTAGE_DATABASE_URL is set, as test_store_pg.py does. Rows are seeded and read as
the login role (the Compose superuser), which RLS does not bind, so every event's rows show. The
guards fail when a migration adds a table with event rows or a column naming a person that the
seeds here (and so the forgetting) do not cover.
"""

from __future__ import annotations

import json
import os
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import asyncpg
import pytest
from conftest import START, World, owner_and_member
from lanstage_kit import Bus, Event, tenant_scope
from lanstage_kit.testing import MemoryStreamStore, require_test_database_url

from lanstage_admin.alert_db import PgAlertStore
from lanstage_admin.auth import Auth
from lanstage_admin.auth_db import PgAuthStore
from lanstage_admin.db import MemoryStore, PgStore, ProfileEvent, SettingsChange
from lanstage_admin.fix_db import PgFixStore
from lanstage_admin.forget import Forget
from lanstage_admin.forget_db import EVENT_DOCUMENTS, PLATFORM_DOCUMENTS

URL = os.environ.get("LANSTAGE_DATABASE_URL")
T0 = datetime(2026, 12, 23, 18, 0, tzinfo=UTC)
# Admin's own ids are a UUID with hyphens (auth_db.new_user_id).
GONE = "u_0f6c1d52-9a7e-4b1e-8f3a-5d2c6b7e8a90"
KEPT = "u_7d1e2f30-1b2c-4d5e-9f60-718293a4b5c6"
PERSON_COLUMNS = ("user_id", "actor_user_id")


@pytest.fixture
async def pool() -> AsyncIterator[asyncpg.Pool]:
    if not URL:
        pytest.skip("LANSTAGE_DATABASE_URL not set")
    await require_test_database_url(URL)
    store = await PgStore.connect(URL)
    async with store.pool.acquire() as conn:
        tables = await admin_tables(conn)
        await conn.execute(f"TRUNCATE {', '.join(t for t in tables if t != 'admin_migrations')}")
    yield store.pool
    await store.close()


async def admin_tables(conn: Any) -> list[str]:
    rows = await conn.fetch(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'"
        " AND table_name LIKE 'admin\\_%' ORDER BY table_name"
    )
    return [r["table_name"] for r in rows]


async def tables_with(conn: Any, where: str) -> set[str]:
    rows = await conn.fetch(
        "SELECT DISTINCT table_name FROM information_schema.columns WHERE table_schema = 'public'"
        f" AND table_name LIKE 'admin\\_%' AND ({where})"
    )
    return {r["table_name"] for r in rows}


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


def forgetter(pool: asyncpg.Pool, files: Path, events: list[str]) -> tuple[Forget, Auth]:
    auth = Auth(PgAuthStore(pool), Bus(MemoryStreamStore(), "admin"), None, None)

    async def every_event() -> list[str]:
        return events

    forget = Forget(pool, PgAlertStore(pool), PgFixStore(pool), auth, files, every_event)
    return forget, auth


def deleted(kind: str, **data: str) -> Event:
    return Event(
        id="d1",
        type=f"tenants.{kind}.deleted",
        version=1,
        time=T0.isoformat(),
        source="tenants",
        data=data,
        tenant=None,
    )


async def counts(conn: Any, tables: set[str], tenant: str) -> dict[str, int]:
    return {
        t: await conn.fetchval(f"SELECT count(*) FROM {t} WHERE tenant_id = $1", tenant)
        for t in sorted(tables)
    }


async def naming(conn: Any, person: str) -> list[str]:
    """Every admin table with a row that holds `person` anywhere, in any column."""
    found = []
    for table in await admin_tables(conn):
        query = f"SELECT count(*) FROM {table} t WHERE strpos(t::text, $1) > 0"
        if await conn.fetchval(query, person):
            found.append(table)
    return found


async def test_every_document_is_looked_through(pool: asyncpg.Pool) -> None:
    """Any jsonb document may carry a user id: a new one joins forget_db's lists."""
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            "SELECT table_name, column_name FROM information_schema.columns"
            " WHERE table_schema = 'public' AND table_name LIKE 'admin\\_%'"
            " AND data_type = 'jsonb'"
        )
    assert {(r["table_name"], r["column_name"]) for r in rows} == {
        *EVENT_DOCUMENTS,
        *PLATFORM_DOCUMENTS,
    }


async def test_a_deleted_event_leaves_no_row_in_any_admin_table(
    pool: asyncpg.Pool, tmp_path: Path
) -> None:
    async with pool.acquire() as conn:
        await seed_person(conn, KEPT, None)
        for tenant in ("gone", "kept"):
            await seed_event(conn, tenant, KEPT)
        per_event = await tables_with(conn, "column_name = 'tenant_id'")
        before = await counts(conn, per_event, "kept")
        # The guard: every table with event rows is seeded, so the check below covers it.
        assert {t for t, n in (await counts(conn, per_event, "gone")).items() if n == 0} == set()
    for tenant in ("gone", "kept"):
        (tmp_path / tenant / "admin/event").mkdir(parents=True)
        (tmp_path / tenant / "admin/event/profile.yaml").write_text("version: 1\n")
    (tmp_path / "gone/screen").mkdir()
    forget, _ = forgetter(pool, tmp_path, ["kept"])
    for _ in range(2):  # handled twice: the second finds nothing left and changes nothing
        await forget.on_tenants_event(deleted("tenant", tenant_id="gone"))
    async with pool.acquire() as conn:
        assert {t: n for t, n in (await counts(conn, per_event, "gone")).items() if n} == {}
        assert await counts(conn, per_event, "kept") == before
    assert not (tmp_path / "gone/admin").exists()
    assert (tmp_path / "gone/screen").is_dir()  # another module's files are its own to delete
    assert (tmp_path / "kept/admin/event/profile.yaml").is_file()


async def test_a_deleted_event_with_a_bad_id_deletes_nothing(
    pool: asyncpg.Pool, tmp_path: Path
) -> None:
    (tmp_path / "admin").mkdir()
    forget, _ = forgetter(pool, tmp_path, [])
    await forget.on_tenants_event(deleted("tenant", tenant_id=".."))
    await forget.on_tenants_event(deleted("tenant", tenant_id=""))
    assert (tmp_path / "admin").is_dir()


async def test_a_deleted_person_leaves_no_trace_in_any_admin_table(
    pool: asyncpg.Pool, tmp_path: Path
) -> None:
    async with pool.acquire() as conn:
        await seed_person(conn, KEPT, None)
        await seed_person(conn, GONE, KEPT)
        for tenant in ("one", "two"):
            await seed_event(conn, tenant, GONE)
        await seed_event(conn, "three", KEPT)
        await seed_platform(conn, GONE)
        await conn.execute("UPDATE admin_roles SET granted_by = $1 WHERE user_id = $2", GONE, KEPT)
        # The guard: every table with a column naming a person names GONE before the delete.
        named = await tables_with(
            conn, f"column_name IN {PERSON_COLUMNS} OR column_name LIKE '%\\_by'"
        )
        assert named - set(await naming(conn, GONE)) == set()
    copies = tmp_path / "one/admin/copies"
    copies.mkdir(parents=True)
    (copies / "20261223T180000000000-0a1b2c3d.zip").write_bytes(b"zip")
    note = {"at": T0.isoformat(), "by": GONE, "before": "Demo Event"}
    (copies / "20261223T180000000000-0a1b2c3d.json").write_text(json.dumps(note))
    forget, auth = forgetter(pool, tmp_path, ["one", "three", "two"])
    for _ in range(2):
        said = await forget.on_tenants_event(deleted("user", user_id=GONE))
        assert said is not None and said.data["user_id"] == GONE and said.data["rights"] == []
    async with pool.acquire() as conn:
        assert await naming(conn, GONE) == []
        # What happened and when stays, without who; another person's rows keep them.
        row = await conn.fetchrow(
            "SELECT actor_user_id, what FROM admin_tenant_profile_history WHERE tenant_id = 'one'"
        )
        assert (row["actor_user_id"], row["what"]) == (None, "saved")
        assert (
            await conn.fetchval(
                "SELECT actor_user_id FROM admin_tenant_profile_history WHERE tenant_id = 'three'"
            )
            == KEPT
        )
        assert await conn.fetchval("SELECT count(*) FROM admin_users WHERE id = $1", KEPT) == 1
        assert await conn.fetchval("SELECT count(*) FROM admin_alert_mutes") == 3
        body = json.loads(
            await conn.fetchval("SELECT body FROM admin_incidents WHERE tenant_id = 'two'")
        )
    # Saved over the rev an engine round may have read, so that round can't write GONE back.
    assert body["rev"] == 4
    assert body["timeline"][1] == {"at": T0.isoformat(), "what": "acked", "note": "on it"}
    assert "acked_by" not in body
    assert json.loads((copies / "20261223T180000000000-0a1b2c3d.json").read_text()) == {
        "at": T0.isoformat(),
        "before": "Demo Event",
    }
    with tenant_scope("one"):
        history = await PgStore(pool).profile_history(10)
        changes = await PgStore(pool).recent_changes(10)
    assert [(e.what, e.actor_user_id) for e in history] == [("saved", None)]
    assert [c.actor_user_id for c in changes] == [None]
    assert await auth.user(GONE) is None


async def test_the_pages_open_once_who_is_forgotten(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    """History and the Settings list keep what happened and when, and say "someone" for who."""
    owner, _ = await owner_and_member(world, caplog)
    store = world.service.store
    assert isinstance(store, MemoryStore)
    store.history["demo"] = [ProfileEvent("saved", "Demo Event", None, START)]
    store.changes["demo"] = [SettingsChange("admin", {"language": "fi"}, None, START)]
    store.profiles["demo"] = {"name": "Demo Event", "modules": {}}
    store.loads["demo"] = (START, None)
    browser = world.browser(owner)
    profile = await browser.get("/admin/profile")
    assert profile.status_code == 200
    assert "Saved" in profile.text and "someone" in profile.text
    settings = await browser.get("/admin/settings")
    assert settings.status_code == 200
    assert "<b>Someone</b>" in settings.text
