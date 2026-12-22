"""Notify's status for admin's control center (#744; contracts/notify.md, Status): the phones with
push on, when a push last went out, and how many members checked in on arrival. Counts only."""

from __future__ import annotations

from datetime import timedelta

import httpx
from conftest import KEY, NOW, Env
from lanstage_kit import ServiceIdentity
from lanstage_kit.tenant import tenant_scope
from test_checkin import check_in, code

URL = "/internal/notify/status"


async def status(env: Env, tenant: str = "ev-a", service: str = "admin") -> httpx.Response:
    async with env.internal() as c:
        headers = ServiceIdentity(service, KEY).headers("notify")
        return await c.get(URL, params={"tenant_id": tenant}, headers=headers)


async def sent_push(env: Env, tenant: str, key: str, status: str, minutes: int) -> None:
    at = NOW + timedelta(minutes=minutes)
    with tenant_scope(tenant):
        async with env.db.tenant() as conn:
            await conn.execute(
                "INSERT INTO notify_notifications (id, topic, part, audience, title, body,"
                " channels, source_event_id, created_at, expires_at) VALUES ($1, 't', 'event',"
                " 'public', 't', 'b', '{push}', $1, $2, $2)",
                key,
                at,
            )
            await conn.execute(
                "INSERT INTO notify_deliveries (notification_id, recipient, channel, status,"
                " created_at, done_at) VALUES ($1, $1, 'push', $2, $3, $3)",
                key,
                status,
                at,
            )


async def test_admin_reads_the_events_counts(env: Env) -> None:
    empty = await status(env)
    assert empty.status_code == 200, empty.text
    assert empty.json() == {"push_subscriptions": 0, "last_push_at": None, "checked_in": 0}
    for name in ("p1", "p2"):
        assert (await env.subscribe(name)).status_code in (200, 201)
    now = await code(env)
    await check_in(env, "u_a", {"purpose": "arrival", "code": now["code"]})
    await sent_push(env, "ev-a", "n1", "sent", 5)
    await sent_push(env, "ev-a", "n2", "failed", 9)  # never reached a phone
    found = (await status(env)).json()
    assert found == {
        "push_subscriptions": 2,
        "last_push_at": "2026-11-20T17:05:00Z",
        "checked_in": 1,
    }
    # Another event's counts are its own.
    other = (await status(env, "ev-b")).json()
    assert other == {"push_subscriptions": 0, "last_push_at": None, "checked_in": 0}


async def test_only_admin_may_read_it(env: Env) -> None:
    refused = await status(env, service="screen")
    assert refused.status_code == 403 and refused.json()["error"]["code"] == "service_forbidden"
    assert (await status(env, "ev-gone")).status_code == 404
    async with env.internal() as c:
        assert (await c.get(URL, params={"tenant_id": "ev-a"})).status_code == 401
