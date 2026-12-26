"""The reminders' store, the memory twin and Postgres alike (#1602): one row per event, doors'
time and reminder, kept once; unsent ones read back; each event's rows its own (RLS)."""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
from lanstage_kit.testing import require_test_database_url

from lanstage_admin.db import PgStore
from lanstage_admin.ready_reminders import Kept, MemoryReminderStore, ReminderStore
from lanstage_admin.ready_reminders_db import PgReminderStore

URL = os.environ.get("LANSTAGE_DATABASE_URL")
DOORS = datetime(2026, 11, 14, 10, 0, tzinfo=UTC)


@pytest.fixture(params=["memory", "postgres"])
async def store(request: pytest.FixtureRequest) -> AsyncIterator[ReminderStore]:
    if request.param == "memory":
        yield MemoryReminderStore()
        return
    if not URL:
        pytest.skip("LANSTAGE_DATABASE_URL not set")
    await require_test_database_url(URL)
    settings = await PgStore.connect(URL)
    async with settings.pool.acquire() as conn:
        await conn.execute("TRUNCATE admin_ready_reminders")
    yield PgReminderStore(settings.pool)
    await settings.close()


def kept(reminder: str = "week", doors: datetime = DOORS) -> Kept:
    due = doors - timedelta(days=7)
    return Kept(doors, reminder, due, {"id": f"e-{reminder}", "type": "admin.ready.reminded"})


async def test_kept_once_and_read_back_until_sent(store: ReminderStore) -> None:
    assert not await store.has("demo", DOORS, "week")
    assert await store.keep("demo", kept()) is True
    assert await store.keep("demo", kept()) is False
    assert await store.has("demo", DOORS, "week")
    due = DOORS - timedelta(days=7)
    assert await store.unsent("demo", due) == [kept()]
    assert await store.unsent("demo", due + timedelta(seconds=1)) == []
    await store.sent("demo", DOORS, "week", due)
    assert await store.unsent("demo", due) == []
    # Another doors' time is another reminder.
    assert await store.keep("demo", kept(doors=DOORS + timedelta(days=1))) is True


async def test_each_event_keeps_its_own(store: ReminderStore) -> None:
    await store.keep("demo", kept())
    assert not await store.has("other", DOORS, "week")
    assert await store.unsent("other", DOORS - timedelta(days=30)) == []
