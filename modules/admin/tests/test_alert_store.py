"""The alert store, its memory twin and Postgres alike: incidents, facts and mutes per scope, the
platform's day, retention (D8) and, on Postgres, row-level security between events (D7).

Postgres runs when LANSTAGE_DATABASE_URL is set, as test_store_pg.py does."""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta

import pytest
from lanstage_kit.testing import require_test_database_url

from lanstage_admin.alert_db import PgAlertStore
from lanstage_admin.alert_rules import Fact, Incident, Mute
from lanstage_admin.alert_store import AlertStore, MemoryAlertStore
from lanstage_admin.db import PgStore

URL = os.environ.get("LANSTAGE_DATABASE_URL")
T0 = datetime(2026, 12, 20, 20, 0, tzinfo=UTC)
TABLES = (
    "admin_incidents, admin_alert_facts, admin_alert_mutes, admin_alert_tenants,"
    " admin_platform_incidents, admin_platform_mutes, admin_platform_alerts"
)


@pytest.fixture(params=["memory", "postgres"])
async def store(request: pytest.FixtureRequest) -> AsyncIterator[AlertStore]:
    if request.param == "memory":
        yield MemoryAlertStore()
        return
    if not URL:
        pytest.skip("LANSTAGE_DATABASE_URL not set")
    await require_test_database_url(URL)
    settings = await PgStore.connect(URL)
    async with settings.pool.acquire() as conn:  # the login role: RLS does not bind it
        await conn.execute(f"TRUNCATE {TABLES}")
    yield PgAlertStore(settings.pool)
    await settings.close()


def incident(n: int, subject: str = "screen:a", **over: object) -> Incident:
    base = Incident(
        f"inc{n}",
        subject,
        "screen_dark",
        "down",
        "Lobby screen",
        "event",
        T0 + timedelta(minutes=n),
        timeline=({"at": T0.isoformat(), "what": "opened"},),
        parts=("a", "b"),
    )
    return replace(base, **over)  # type: ignore[arg-type]


async def test_incidents_round_trip_whole(store: AlertStore) -> None:
    told = incident(1, told_at=T0, acked_by="u_01a2-uuid-like", muted_until=T0)
    assert await store.save("demo", [told]) == {"inc1"}
    told = replace(told, rev=1)
    assert await store.incident("demo", "inc1") == told
    assert await store.open_incidents("demo") == {"screen:a": told}
    closed = incident(1, closed_at=T0 + timedelta(hours=1), rev=1)
    await store.save("demo", [closed])
    assert await store.open_incidents("demo") == {}
    closed = replace(closed, rev=2)
    assert await store.incidents("demo", closed=True, before=None, limit=10) == [closed]


async def test_a_save_over_an_older_read_is_refused(store: AlertStore) -> None:
    """Two writers read the incident at one save; the second to save leaves the first's."""
    await store.save("demo", [incident(1)])
    read = await store.incident("demo", "inc1")
    assert read is not None
    acked = replace(read, acked_by="u_1")
    assert await store.save("demo", [acked]) == {"inc1"}
    reminded = replace(read, reminders=1, closed_at=T0)
    assert await store.save("demo", [reminded, incident(2, "screen:b")]) == {"inc2"}
    assert await store.incident("demo", "inc1") == replace(acked, rev=2)


async def test_history_is_newest_first_and_pages_by_opening(store: AlertStore) -> None:
    done = [incident(n, f"screen:{n}", closed_at=T0 + timedelta(hours=2)) for n in range(1, 5)]
    await store.save("demo", done)
    page = await store.incidents("demo", closed=True, before=None, limit=2)
    assert [i.id for i in page] == ["inc4", "inc3"]
    rest = await store.incidents("demo", closed=True, before=page[-1].opened_at, limit=5)
    assert [i.id for i in rest] == ["inc2", "inc1"]


async def test_history_pages_past_incidents_opened_at_one_time(store: AlertStore) -> None:
    """One engine round opens several incidents at one time: a page boundary among them skips
    none, as the next page starts after the last one shown by (opened_at, id)."""
    same = [incident(n, f"screen:{n}", opened_at=T0) for n in range(1, 6)]
    await store.save("demo", same)
    page = await store.incidents("demo", closed=None, before=None, limit=2)
    last = page[-1]
    rest = await store.incidents(
        "demo", closed=None, before=last.opened_at, before_id=last.id, limit=10
    )
    assert sorted(i.id for i in (*page, *rest)) == [f"inc{n}" for n in range(1, 6)]
    assert len(page) + len(rest) == 5


async def test_history_takes_open_and_closed_and_filters_by_kind(store: AlertStore) -> None:
    back = incident(1, "screen:a", closed_at=T0 + timedelta(hours=2))
    still = replace(incident(2, "bot"), kind="bot_offline")
    await store.save("demo", [back, still])
    both = await store.incidents("demo", closed=None, before=None, limit=5)
    assert [i.id for i in both] == ["inc2", "inc1"]
    bots = await store.incidents("demo", closed=None, before=None, limit=5, kinds=("bot_offline",))
    assert [i.id for i in bots] == ["inc2"]


async def test_facts_and_mutes_per_scope(store: AlertStore) -> None:
    fact = Fact("screen:a", False, T0, "screen_dark", "Lobby", flips=(T0,), zone="main")
    await store.put_fact("demo", fact)
    assert await store.facts("demo") == {"screen:a": fact}
    assert await store.facts("other") == {}
    await store.drop_fact("demo", "screen:a")
    assert await store.facts("demo") == {}
    mute = Mute(T0 + timedelta(hours=1), "u_1", "cable")
    await store.set_mute("demo", "screen:a", mute)
    await store.set_mute(None, "part:agenda", Mute(T0 + timedelta(minutes=5), "u_2"))
    assert await store.mutes("demo", T0) == {"screen:a": mute}
    assert await store.mutes("demo", T0 + timedelta(hours=1)) == {}  # a mute ends by itself
    assert list(await store.mutes(None, T0)) == ["part:agenda"]
    await store.set_mute("demo", "screen:a", None)
    assert await store.mutes("demo", T0) == {}


async def test_the_platform_is_its_own_scope(store: AlertStore) -> None:
    await store.save(None, [incident(1, "part:agenda", audience="platform")])
    await store.save("demo", [incident(2)])
    assert list(await store.open_incidents(None)) == ["part:agenda"]
    assert list(await store.open_incidents("demo")) == ["screen:a"]
    assert await store.incident(None, "inc2") is None
    assert await store.alert_tenants() == ["demo"]


async def test_the_alerts_on_until_day(store: AlertStore) -> None:
    assert await store.alerts_until() is None
    await store.set_alerts_until(date(2026, 12, 24), "u_super", T0)
    assert await store.alerts_until() == (date(2026, 12, 24), "u_super")
    await store.set_alerts_until(None, "u_super", T0)
    assert await store.alerts_until() is None


async def test_retention_and_a_deleted_event(store: AlertStore) -> None:
    old = incident(1, "part:a", closed_at=T0 - timedelta(days=91))
    recent = incident(2, "part:b", closed_at=T0 - timedelta(days=1))
    still = incident(3, "part:c")
    await store.save(None, [old, recent, still])
    assert await store.sweep_platform(T0 - timedelta(days=90)) == 1
    assert await store.incident(None, "inc1") is None
    assert await store.incident(None, "inc3") == replace(still, rev=1)
    await store.save("gone", [incident(4)])
    await store.put_fact("gone", Fact("bot", True, T0))
    await store.forget_tenant("gone")
    assert await store.open_incidents("gone") == {}
    assert await store.facts("gone") == {}
    assert "gone" not in await store.alert_tenants()


async def test_postgres_keeps_events_apart(store: AlertStore) -> None:
    """An event's rows are invisible from another event's transaction (RLS, D7)."""
    if not isinstance(store, PgAlertStore):
        pytest.skip("row-level security is Postgres's")
    await store.save("leak-a", [incident(1)])
    await store.put_fact("leak-a", Fact("bot", False, T0, "bot_offline"))
    assert await store.incident("leak-b", "inc1") is None
    assert await store.facts("leak-b") == {}
    async with store.pool.acquire() as conn:
        rows = await conn.fetch("SELECT tenant_id FROM admin_incidents")
    assert [r["tenant_id"] for r in rows] == ["leak-a"]


@pytest.mark.parametrize("scope", ["demo", None])
async def test_queued_events_wait_until_sent(store: AlertStore, scope: str | None) -> None:
    """The engine's outbox: events committed with their incident, open or closed, until sent;
    marking some sent keeps the rest in order and whatever else changed meanwhile."""
    queued = tuple({"id": f"ev{n}", "type": "admin.alert.opened", "data": {"n": n}} for n in (1, 2))
    closed = incident(1, "screen:a", closed_at=T0, outbox=queued[:1])
    await store.save(scope, [closed, incident(2, "screen:b", outbox=queued), incident(3, "x:c")])
    assert [i.id for i in await store.pending(scope)] == ["inc1", "inc2"]
    await store.save(scope, [incident(2, "screen:b", outbox=queued, acked_by="u_1", rev=1)])
    await store.sent(scope, "inc2", ["ev1"])
    await store.sent(scope, "inc1", ["ev1"])
    [left] = await store.pending(scope)
    assert (left.id, left.outbox, left.acked_by) == ("inc2", queued[1:], "u_1")
    await store.sent(scope, "inc2", ["ev2"])
    assert await store.pending(scope) == []
    assert (await store.incident(scope, "inc2")).outbox == ()  # type: ignore[union-attr]
