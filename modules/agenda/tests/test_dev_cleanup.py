"""The test-run cleanup's agenda part (#1034; contracts/agenda.md, Dev only): the run's items go
as the mirror removes them, with their log, fired reminders, undo steps and last post; the
tombstones stay, so a replay of the stream never brings them back; another cup's stay."""

from __future__ import annotations

from typing import Any

from conftest import KEY, Env
from lanstage_kit import Health, ServiceIdentity
from test_mirror import feed, items, session

from lanstage_agenda.app import create_app

TOURNAMENT = ServiceIdentity("tournament", KEY)
SCOPE: dict[str, Any] = {
    "tournament_id": "tn_test",
    "session_ids": ["ts_test"],
    "agenda_item_ids": [],
}


async def post(env: Env, path: str, who: ServiceIdentity = TOURNAMENT, app: Any = None) -> Any:
    async with env.internal() if app is None else env.internal_to(app) as c:
        return await c.post(
            f"/internal/agenda/dev/{path}",
            params={"tenant_id": "ev-a"},
            json=SCOPE,
            headers=who.headers("agenda"),
        )


async def count(env: Env, sql: str) -> int:
    async with env.db.pool.acquire() as conn:
        value: int = await conn.fetchval(sql)
    return value


async def test_refused_outside_dev_and_for_other_modules(env: Env) -> None:
    off = create_app(env.deps, Health("agenda", "dev", {}), env.resolver, env.identity)
    assert (await post(env, "cleanup", app=off)).status_code == 404
    assert (await post(env, "residue", app=off)).status_code == 404
    screen = ServiceIdentity("screen", KEY)
    assert (await post(env, "cleanup", screen)).status_code == 403


async def test_the_runs_items_go_with_their_log_and_stay_gone(env: Env) -> None:
    await feed(env, "added", session=session(id="ts_test", tournament_id="tn_test"))
    await feed(env, "added", session=session(id="ts_demo", tournament_id="tn_demo"))
    test_item = next(
        i for i in await items(env) if i["links"]["tournament_session_id"] == "ts_test"
    )
    async with env.db.pool.acquire() as conn:
        await conn.execute(
            "INSERT INTO agenda_reminders_fired (tenant_id, item_id, lead_minutes)"
            " VALUES ('ev-a', $1, 30), ('ev-a', 'it_other', 30)",
            test_item["id"],
        )
        await conn.execute(
            "INSERT INTO agenda_undo (tenant_id, id, actor_user_id, steps, expires_at)"
            " VALUES ('ev-a', 'un_1', 'u_org', $1, now() + interval '2 minutes')",
            f'[{{"item_id": "{test_item["id"]}"}}]',
        )
    left = (await post(env, "residue")).json()["left"]
    assert left["agenda_items"] == 1 and left["agenda_changes"] >= 1
    r = await post(env, "cleanup")
    assert r.status_code == 200, r.text
    removed = r.json()["removed"]
    assert removed["agenda_items"] == 1 and removed["agenda_reminders_fired"] == 1
    assert removed["agenda_undo"] == 1
    assert [i["links"]["tournament_session_id"] for i in await items(env)] == ["ts_demo"]
    assert "agenda.item.removed" in [e["type"] for e in env.events()]
    assert await count(env, "SELECT count(*) FROM agenda_reminders_fired") == 1
    demo_log = "SELECT count(*) FROM agenda_changes WHERE item_id <> $$" + test_item["id"] + "$$"
    assert await count(env, demo_log) >= 1
    # The tombstone stays: the stream's `added` replayed at a restart makes no item.
    await feed(env, "added", session=session(id="ts_test", tournament_id="tn_test", revision=99))
    assert [i["links"]["tournament_session_id"] for i in await items(env)] == ["ts_demo"]
    assert (await post(env, "residue")).json() == {"left": {}}
    assert (await post(env, "cleanup")).json() == {"removed": {}}


async def test_the_last_post_goes_only_when_it_names_the_run(env: Env) -> None:
    async with env.db.pool.acquire() as conn:
        await conn.execute(
            "INSERT INTO agenda_last_post (tenant_id, event_type, data) VALUES ($1, $2, $3)",
            "ev-a",
            "agenda.item.added",
            '{"item": {"links": {"tournament_session_id": "ts_test"}}}',
        )
    assert (await post(env, "cleanup")).json()["removed"] == {"agenda_last_post": 1}


async def test_an_item_linked_by_the_cup_alone_counts_once(env: Env) -> None:
    # #1342: a session the run does not list, of the Test Cup: no mirror pass removes its item, the
    # rows' delete does, and the report counted it before the mirror pass and again there.
    await feed(env, "added", session=session(id="ts_extra", tournament_id="tn_test"))
    assert (await post(env, "residue")).json()["left"]["agenda_items"] == 1
    removed = (await post(env, "cleanup")).json()["removed"]
    assert removed["agenda_items"] == 1
    assert await items(env) == []
