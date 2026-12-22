"""The delivery store and the event's webhook, the memory twin and Postgres alike (#1303): a claim
and the webhook's take never both win one event, each event's rows stay its own (RLS), and a
deleted event takes its deliveries and webhook with it."""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from lanstage_kit.testing import require_test_database_url

from lanstage_admin.alert_db import PgAlertStore
from lanstage_admin.alert_delivery import RETRY, WAIT, Delivery, DeliveryStore, MemoryDeliveryStore
from lanstage_admin.alert_delivery_db import PgDeliveryStore, PgWebhookStore
from lanstage_admin.alert_webhook_store import Kept, MemoryWebhookStore, WebhookStore
from lanstage_admin.db import PgStore

URL = os.environ.get("LANSTAGE_DATABASE_URL")
T0 = datetime(2026, 12, 21, 20, 0, tzinfo=UTC)
Stores = tuple[DeliveryStore, WebhookStore, Any]
TABLES = "admin_alert_deliveries, admin_platform_alert_deliveries, admin_alert_webhooks"


@pytest.fixture(params=["memory", "postgres"])
async def stores(
    request: pytest.FixtureRequest,
) -> AsyncIterator[Stores]:
    if request.param == "memory":
        yield MemoryDeliveryStore(), MemoryWebhookStore(), None
        return
    if not URL:
        pytest.skip("LANSTAGE_DATABASE_URL not set")
    await require_test_database_url(URL)
    settings = await PgStore.connect(URL)
    async with settings.pool.acquire() as conn:
        await conn.execute(f"TRUNCATE {TABLES}")
    yield PgDeliveryStore(settings.pool), PgWebhookStore(settings.pool), settings.pool
    await settings.close()


def row(n: int, incident: str = "inc1", at: datetime = T0) -> Delivery:
    data = {"id": incident, "deliver": True}
    return Delivery(f"e{n}", incident, "admin.alert.opened", data, at + timedelta(seconds=n))


@pytest.mark.parametrize("scope", ["demo", None])
async def test_a_claim_and_the_webhook_s_take_never_both_win(
    stores: Stores, scope: str | None
) -> None:
    store, _, _ = stores
    await store.add(scope, [row(1), row(2)])
    await store.add(scope, [replace(row(1), state="bot")])  # kept as it was
    assert await store.claim(scope, "e1") is True
    assert await store.claim(scope, "e1") is True
    assert await store.claim(scope, "nope") is None
    due = await store.due(scope, T0 + WAIT + timedelta(seconds=5))
    assert [d.event_id for d in due] == ["e2"]
    assert await store.take(scope, due[0]) is True
    assert await store.take(scope, due[0]) is False
    assert await store.claim(scope, "e2") is False
    await store.release(scope, "e1", T0)
    [again] = await store.due(scope, T0)
    assert again.event_id == "e1" and again.state == "failed"


@pytest.mark.parametrize("scope", ["demo", None])
async def test_what_the_webhook_sent_and_the_newest_per_incident(
    stores: Stores, scope: str | None
) -> None:
    store, _, _ = stores
    await store.add(scope, [row(1), row(2, "inc2"), row(3)])
    sent = replace(row(1), state="webhook", sent_at=T0, how="post", message_id="m1")
    await store.save(scope, sent)
    failed = replace(row(3), state="failed", next_at=T0 + RETRY)
    await store.save(scope, failed)
    assert await store.message_of(scope, "inc1") == "m1"
    assert await store.message_of(scope, "inc2") is None
    newest = await store.newest(scope, ["inc1", "inc2"])
    assert newest["inc1"].event_id == "e3" and newest["inc1"].state == "failed"
    assert [d.event_id for d in await store.sent_since(scope, T0)] == ["e1"]
    assert await store.due(scope, T0 + RETRY - timedelta(seconds=1)) == [
        d for d in await store.due(scope, T0 + RETRY - timedelta(seconds=1)) if d.event_id == "e2"
    ]


async def test_events_keep_their_own_and_a_deleted_one_takes_them(stores: Stores) -> None:
    store, hooks, pool = stores
    await store.add("demo", [row(1)])
    await store.add("other", [row(2)])
    assert await store.claim("other", "e1") is None
    kept = Kept("sealed", "WXYZ", "u1", T0)
    await hooks.put("demo", kept)
    assert await hooks.get("demo") == kept and await hooks.get("other") is None
    if pool is None:
        return
    await PgAlertStore(pool).forget_tenant("demo")
    assert await hooks.get("demo") is None and await store.newest("demo", ["inc1"]) == {}
    assert (await store.newest("other", ["inc1"]))["inc1"].event_id == "e2"
