"""The test-run cleanup's notify part (#1034; contracts/notify.md, Dev only): the notifications
of the run's events go for everyone, with their deliveries and dedupe keys; the simulated people
lose everything, as `DELETE /api/notify/me` does; real people keep the rest."""

from __future__ import annotations

from typing import Any

import httpx
from conftest import KEY, Env
from lanstage_kit import Health, ServiceIdentity, TenantResolver

from lanstage_notify.app import create_app

TOURNAMENT = ServiceIdentity("tournament", KEY)
SCOPE: dict[str, Any] = {
    "event_ids": ["ev_test"],
    "agenda_event_ids": ["ev_item"],
    "sim_user_ids": ["sim-t1-1"],
    "session_ids": ["ts_test"],
    "match_ids": ["tm_test"],
    "agenda_item_ids": ["ai_test"],
}


async def post(env: Env, path: str, who: ServiceIdentity = TOURNAMENT, app: Any = None) -> Any:
    transport = httpx.ASGITransport(app=env.app if app is None else app)
    async with httpx.AsyncClient(transport=transport, base_url="http://notify:8080") as c:
        return await c.post(
            f"/internal/notify/dev/{path}",
            params={"tenant_id": "ev-a"},
            json=SCOPE,
            headers=who.headers("notify"),
        )


async def notification(conn: Any, nid: str, user: str | None, event: str) -> None:
    await conn.execute(
        "INSERT INTO notify_notifications (tenant_id, id, topic, part, audience, user_id, title,"
        " body, channels, source_event_id, created_at, expires_at) VALUES ('ev-a', $1,"
        " 'tournament', $2, $3, $4, 'T', 'B', '{push}', $5, now(), now() + interval '1 hour')",
        nid,
        "event" if user is None else "personal",
        "public" if user is None else "personal",
        user,
        event,
    )


async def rows(env: Env, sql: str) -> list[Any]:
    async with env.db.pool.acquire() as conn:
        return [tuple(r) for r in await conn.fetch(sql)]


async def test_refused_outside_dev_and_for_other_modules(env: Env) -> None:
    off = create_app(
        env.deps,
        Health("notify", "dev", {}),
        TenantResolver("http://tenants"),
        ServiceIdentity("notify", KEY),
    )
    assert (await post(env, "cleanup", app=off)).status_code == 404
    assert (await post(env, "residue", app=off)).status_code == 404
    assert (await post(env, "cleanup", ServiceIdentity("screen", KEY))).status_code == 403


async def test_the_runs_notifications_go_and_the_sim_people_with_them(env: Env) -> None:
    async with env.db.pool.acquire() as conn:
        await notification(conn, "n_public", None, "ev_test")
        await notification(conn, "n_po", "u_po", "ev_test")
        await notification(conn, "n_po_demo", "u_po", "ev_demo")
        await notification(conn, "n_sim_other", "sim-t1-1", "ev_other")
        await conn.execute(
            "INSERT INTO notify_deliveries (tenant_id, notification_id, recipient, channel, status,"
            " created_at) VALUES ('ev-a', 'n_po', 'user:u_po', 'push', 'sent', now())"
        )
        await conn.execute(
            "INSERT INTO notify_dedupe (tenant_id, key) VALUES ('ev-a', $1), ('ev-a', $2)",
            "tournament\x1fev_test\x1fpersonal",
            "tournament\x1fev_demo",
        )
        await conn.execute(
            "INSERT INTO notify_people (tenant_id, user_id, dm_fallback, channels)"
            " VALUES ('ev-a', 'sim-t1-1', true, '{}'), ('ev-a', 'u_po', true, '{}')"
        )
    left = (await post(env, "residue")).json()["left"]
    assert left["notify_notifications"] == 3 and left["notify_people"] == 1
    r = await post(env, "cleanup")
    assert r.status_code == 200, r.text
    assert r.json()["removed"]["notify_notifications"] == 3
    assert await rows(env, "SELECT id FROM notify_notifications") == [("n_po_demo",)]
    assert await rows(env, "SELECT count(*) FROM notify_deliveries") == [(0,)]
    assert await rows(env, "SELECT key FROM notify_dedupe") == [("tournament\x1fev_demo",)]
    assert await rows(env, "SELECT user_id FROM notify_people") == [("u_po",)]
    assert (await post(env, "residue")).json() == {"left": {}}
    assert (await post(env, "cleanup")).json() == {"removed": {}}


async def test_agenda_events_notifications_go_and_the_residue_reads_what_they_are_about(
    env: Env,
) -> None:
    """#1084: a public schedule notification comes from agenda's event about the Test Cup's item;
    one about the run's session (`entity_id`) that no event of the scope names shows as left."""
    async with env.db.pool.acquire() as conn:
        await notification(conn, "n_schedule", None, "ev_item")
        await notification(conn, "n_about", None, "ev_unknown")
        await conn.execute(
            "UPDATE notify_notifications SET entity_id = 'ts_test' WHERE id = 'n_about'"
        )
        await conn.execute(
            "INSERT INTO notify_dedupe (tenant_id, key) VALUES ('ev-a', $1)",
            "schedule\x1fev_item",
        )
    r = await post(env, "cleanup")
    assert r.json() == {"removed": {"notify_notifications": 1, "notify_dedupe": 1}}
    assert await rows(env, "SELECT id FROM notify_notifications") == [("n_about",)]
    assert (await post(env, "residue")).json() == {"left": {"notify_notifications": 1}}
