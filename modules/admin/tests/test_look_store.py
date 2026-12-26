"""The look store (#1600): the memory twin and Postgres behave the same. The Postgres half runs
when LANSTAGE_DATABASE_URL is set, in a schema of its own that is dropped afterwards."""

from __future__ import annotations

import os
import secrets
from collections.abc import AsyncIterator
from datetime import UTC, datetime

import asyncpg
import pytest

from lanstage_admin.auth_db import AuthStore, PgAuthStore
from lanstage_admin.auth_memory import MemoryAuthStore
from lanstage_admin.db import MIGRATIONS
from lanstage_admin.look_db import LookStore, MemoryLookStore, PgLookStore

NOW = datetime(2026, 12, 25, 18, 2, tzinfo=UTC)
URL = os.environ.get("LANSTAGE_DATABASE_URL")


@pytest.fixture(params=["memory", "postgres"])
async def stores(request: pytest.FixtureRequest) -> AsyncIterator[tuple[AuthStore, LookStore]]:
    if request.param == "memory":
        yield MemoryAuthStore(), MemoryLookStore()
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
        yield PgAuthStore(pool), PgLookStore(pool)
    finally:
        await pool.close()
        await admin.execute(f"DROP SCHEMA {schema} CASCADE")
        await admin.close()


async def test_a_look_is_none_until_picked_then_kept(stores: tuple[AuthStore, LookStore]) -> None:
    auth, looks = stores
    user = await auth.upsert_user("1001", "Olli", NOW, None)
    assert await looks.get(user.id) is None
    assert await looks.set(user.id, "contrast") is True
    assert await looks.get(user.id) == "contrast"
    assert await looks.set(user.id, "device") is True
    assert await looks.get(user.id) == "device"


async def test_postgres_refuses_a_look_it_does_not_know(
    stores: tuple[AuthStore, LookStore],
) -> None:
    auth, looks = stores
    if not isinstance(looks, PgLookStore):
        pytest.skip("the check constraint is Postgres's")
    user = await auth.upsert_user("1001", "Olli", NOW, None)
    with pytest.raises(asyncpg.CheckViolationError):
        await looks.set(user.id, "sepia")
    assert await looks.set("u_nobody", "light") is False
