"""A deleted event or person leaves admin (#1529; contracts/tenants.md, Deleting a tenant and
Deleting a user): every admin table, against Postgres.

Runs when LANSTAGE_DATABASE_URL is set, as test_store_pg.py does. Rows are seeded and read as
the login role (the Compose superuser), which RLS does not bind, so every event's rows show. The
guards fail when a migration adds a table with event rows, a column naming a person or a jsonb
document that the seeds (forget_seeds.py), and so the forgetting, do not cover.
"""

from __future__ import annotations

import json
import os
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import asyncpg
import httpx
import pytest
from conftest import START, World, owner_and_member
from forget_seeds import GONE, KEPT, T0, seed_event, seed_person, seed_platform
from lanstage_kit import (
    AdminClient,
    Bus,
    Event,
    NotSignedIn,
    RightsChecker,
    session_id_from_cookie,
    tenant_scope,
)
from lanstage_kit.testing import MemoryStreamStore, require_test_database_url

from lanstage_admin.alert_db import PgAlertStore
from lanstage_admin.auth import Auth, digest
from lanstage_admin.auth_db import PgAuthStore
from lanstage_admin.db import MemoryStore, PgStore, ProfileEvent, SettingsChange
from lanstage_admin.fix_db import PgFixStore
from lanstage_admin.forget import Forget
from lanstage_admin.forget_db import (
    EVENT_DOCUMENTS,
    EVENT_TABLES,
    EVENT_WHO,
    PLATFORM_DOCUMENTS,
)

URL = os.environ.get("LANSTAGE_DATABASE_URL")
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


def forgetter(
    pool: asyncpg.Pool, files: Path, events: list[str], stale: list[dict[str, Any]] | None = None
) -> tuple[Forget, Auth, RightsChecker]:
    """`stale`: session answers read before the delete committed, sent before asking auth."""
    auth = Auth(PgAuthStore(pool), Bus(MemoryStreamStore(), "admin"), None, None)

    async def admin_session(request: httpx.Request) -> httpx.Response:
        if stale:
            return httpx.Response(200, json=stale.pop(0))
        try:
            body = await auth.session_body(session_id_from_cookie(request.headers.get("cookie")))
        except NotSignedIn:
            return httpx.Response(401, json={"error": {"code": "not_signed_in"}})
        return httpx.Response(200, json=body)

    # Admin's own rights cache, as main.py makes it: asks auth, keeps the answer 30 s.
    admin = httpx.AsyncClient(transport=httpx.MockTransport(admin_session), base_url="http://a")
    rights = RightsChecker(AdminClient("http://a", admin))

    async def every_event() -> list[str]:
        return events

    forget = Forget(
        pool, PgAlertStore(pool), PgFixStore(pool), auth, rights.forget_user, files, every_event
    )
    return forget, auth, rights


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
    forget, _, _ = forgetter(pool, tmp_path, ["kept"])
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
    forget, _, _ = forgetter(pool, tmp_path, [])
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
    forget, auth, _ = forgetter(pool, tmp_path, ["one", "three", "two"])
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


async def test_a_deleted_person_s_account_and_platform_rows_go_before_tenants_is_asked(
    pool: asyncpg.Pool, tmp_path: Path
) -> None:
    # Signed out first, so they can't write their id back into rows already cleared; and gone
    # even when tenants does not answer the list of events, whose rows the bus retries (#1538).
    async with pool.acquire() as conn:
        await seed_person(conn, GONE, None)
        await seed_event(conn, "one", GONE)
        await seed_platform(conn, GONE)
    forget, auth, _ = forgetter(pool, tmp_path, [])

    async def tenants_down() -> list[str]:
        assert await auth.user(GONE) is None
        raise httpx.ConnectError("tenants did not answer")

    forget.events = tenants_down
    with pytest.raises(httpx.ConnectError):
        await forget.on_tenants_event(deleted("user", user_id=GONE))
    async with pool.acquire() as conn:
        left = set(await naming(conn, GONE))
    event_tables = {t for t, _ in (*EVENT_WHO, *EVENT_DOCUMENTS)} | set(EVENT_TABLES)
    assert left and left <= event_tables, left - event_tables


@pytest.mark.parametrize("tenants_answer", [True, False])
async def test_a_deleted_person_s_cached_session_is_refused_at_once(
    pool: asyncpg.Pool, tmp_path: Path, tenants_answer: bool
) -> None:
    """Admin's own pages check through a 30 s cache: it drops the person with their sessions,
    before tenants is asked, so they can't ack, mute or save while their rows are cleared."""
    async with pool.acquire() as conn:
        await seed_person(conn, GONE, None)
    now = datetime.now(UTC)
    await PgAuthStore(pool).create_session(digest("live"), GONE, now, now + timedelta(hours=1))
    forget, _, rights = forgetter(pool, tmp_path, [])
    cookie = "lanstage_session=live"
    assert (await rights.session(cookie)).user_id == GONE  # cached from here on

    async def tenants_down() -> list[str]:
        raise httpx.ConnectError("tenants did not answer")

    if not tenants_answer:
        forget.events = tenants_down
        with pytest.raises(httpx.ConnectError):
            await forget.on_tenants_event(deleted("user", user_id=GONE))
    else:
        await forget.on_tenants_event(deleted("user", user_id=GONE))
    with pytest.raises(NotSignedIn):
        await rights.session(cookie)


@pytest.mark.parametrize("tenants_answer", [True, False])
async def test_a_session_reply_landing_during_the_forgetting_is_not_kept(
    pool: asyncpg.Pool, tmp_path: Path, tenants_answer: bool
) -> None:
    """A session lookup that read the row before the delete committed answers after the early
    drop: the handler drops the person again at its end, tenants down or not (#1569)."""
    async with pool.acquire() as conn:
        await seed_person(conn, GONE, None)
    now = datetime.now(UTC)
    await PgAuthStore(pool).create_session(digest("live"), GONE, now, now + timedelta(hours=1))
    cookie = "lanstage_session=live"
    auth = Auth(PgAuthStore(pool), Bus(MemoryStreamStore(), "admin"), None, None)
    before_delete = await auth.session_body("live")
    forget, _, rights = forgetter(pool, tmp_path, [], stale=[before_delete])

    async def reply_lands() -> list[str]:
        assert await auth.user(GONE) is None  # the account is deleted and dropped by now
        assert (await rights.session(cookie)).user_id == GONE  # the late reply is cached
        if not tenants_answer:
            raise httpx.ConnectError("tenants did not answer")
        return []

    forget.events = reply_lands
    if tenants_answer:
        await forget.on_tenants_event(deleted("user", user_id=GONE))
    else:
        with pytest.raises(httpx.ConnectError):
            await forget.on_tenants_event(deleted("user", user_id=GONE))
    with pytest.raises(NotSignedIn):
        await rights.session(cookie)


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
