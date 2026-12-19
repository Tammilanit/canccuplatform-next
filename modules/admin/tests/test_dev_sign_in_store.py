"""The dev sign-in store (#1035): the memory twin and Postgres must behave the same.

The Postgres half runs when LANSTAGE_DATABASE_URL is set, in a schema of its own that is dropped
afterwards (as tests/test_auth_store.py).
"""

from __future__ import annotations

import os
import secrets
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import asyncpg
import pytest

from lanstage_admin.auth_db import AuthStore, PgAuthStore
from lanstage_admin.auth_memory import MemoryAuthStore
from lanstage_admin.db import MIGRATIONS
from lanstage_admin.dev_sign_in_db import DevStore, MemoryDevStore, PgDevStore

NOW = datetime(2026, 12, 9, 12, 0, tzinfo=UTC)
LATER = NOW + timedelta(hours=24)
URL = os.environ.get("LANSTAGE_DATABASE_URL")
CREW = frozenset({"tournament.crew.manage", "matches.run.manage"})


@pytest.fixture(params=["memory", "postgres"])
async def stores(request: pytest.FixtureRequest) -> AsyncIterator[tuple[AuthStore, DevStore]]:
    if request.param == "memory":
        auth = MemoryAuthStore()
        yield auth, MemoryDevStore(auth)
        return
    if not URL:
        pytest.skip("LANSTAGE_DATABASE_URL not set")
    schema = f"test_{secrets.token_hex(6)}"
    admin = await asyncpg.connect(URL)
    await admin.execute(f"CREATE SCHEMA {schema}")
    pool = await asyncpg.create_pool(URL, server_settings={"search_path": schema})
    async with pool.acquire() as conn:
        for path in sorted(MIGRATIONS.glob("*.sql")):
            await conn.execute(path.read_text())
    try:
        yield PgAuthStore(pool), PgDevStore(pool)
    finally:
        await pool.close()
        await admin.execute(f"DROP SCHEMA {schema} CASCADE")
        await admin.close()


async def test_a_dev_user_is_made_once_and_is_a_member(stores: tuple[AuthStore, DevStore]) -> None:
    auth, dev = stores
    first = await dev.ensure_user("sim-r1-1", "sim-r1-1", NOW)
    again = await dev.ensure_user("sim-r1-1", "sim-r1-1", NOW)
    assert first == again and first.id == "sim-r1-1"
    assert first.discord_id == "dev:sim-r1-1"  # never a Discord snowflake
    assert [p.user.id for p in await auth.people()] == ["sim-r1-1"]
    await auth.remove_user("sim-r1-1", NOW)
    await dev.ensure_user("sim-r1-1", "sim-r1-1", NOW)  # signing in again brings them back
    assert [p.user.id for p in await auth.people()] == ["sim-r1-1"]


async def test_existing_answers_only_a_user_who_was_not_removed(
    stores: tuple[AuthStore, DevStore],
) -> None:
    auth, dev = stores
    olli = await auth.upsert_user("1001", "Olli", NOW)
    assert await dev.existing(olli.id) == olli
    assert await dev.existing("u_nobody") is None
    await auth.remove_user(olli.id, NOW)
    assert await dev.existing(olli.id) is None


async def test_grants_and_revoke_by_run(stores: tuple[AuthStore, DevStore]) -> None:
    auth, dev = stores
    crew = await dev.ensure_user("test-crew", "Test crew", NOW)
    sim = await dev.ensure_user("sim-r1-1", "sim-r1-1", NOW)
    other = await dev.ensure_user("sim-r2-1", "sim-r2-1", NOW)
    olli = await auth.upsert_user("1001", "Olli", NOW)
    assert await dev.rights(crew.id) == frozenset()
    await dev.grant(crew.id, "r1", CREW, NOW)
    assert await dev.rights(crew.id) == CREW
    await dev.grant(crew.id, "r1", frozenset({"matches.run.read"}), NOW)  # replaced, not added
    assert await dev.rights(crew.id) == frozenset({"matches.run.read"})
    for i, user in enumerate((crew, sim, olli, other)):
        run = "r2" if user is other else "r1"
        await dev.create_session(f"h{i}", user.id, run, NOW, LATER)
    await auth.create_session("plain", olli.id, NOW, LATER)  # Olli's own sign-in
    ended = await dev.revoke("r1")
    assert sorted(ended) == sorted([crew.id, sim.id, olli.id])
    assert await dev.rights(crew.id) == frozenset()
    for gone in ("h0", "h1", "h2"):
        assert await auth.get_session(gone) is None
    assert await auth.get_session("h3") is not None and await auth.get_session("plain") is not None
    ids = {u.id for u, _ in await auth.list_users()}
    # The run's simulated users go; the Test crew, another run's and real people stay.
    assert ids == {crew.id, other.id, olli.id}
    assert await dev.revoke("r1") == []


async def test_a_grant_of_another_run_survives_the_revoke(
    stores: tuple[AuthStore, DevStore],
) -> None:
    _, dev = stores
    crew = await dev.ensure_user("test-crew", "Test crew", NOW)
    await dev.grant(crew.id, "r2", CREW, NOW)
    assert await dev.revoke("r1") == []
    assert await dev.rights(crew.id) == CREW
