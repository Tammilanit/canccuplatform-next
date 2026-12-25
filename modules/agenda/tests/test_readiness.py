"""Admin's readiness read (contracts/agenda.md, For admin; #1599): the run of show has items,
and every item that needs an end has one."""

from __future__ import annotations

from typing import Any

from conftest import KEY, Env, at
from lanstage_kit import ServiceIdentity
from test_items import add

URL = "/internal/agenda/readiness"
ADMIN = ServiceIdentity("admin", KEY)


async def _checks(env: Env) -> dict[str, dict[str, Any]]:
    async with env.internal() as c:
        r = await c.get(URL, params={"tenant_id": "ev-a"}, headers=ADMIN.headers("agenda"))
    assert r.status_code == 200, r.text
    return {c["id"]: c for c in r.json()["checks"]}


async def test_an_empty_run_of_show_is_missing(env: Env) -> None:
    checks = await _checks(env)
    items = checks["agenda.items"]
    assert items["ready"] is False and items["severity"] == "serious"
    assert items["text"] == "The run of show is empty"
    assert items["fix"] == {
        "href": "/agenda/add",
        "label": "Add items",
        "right": "agenda.items.write",
    }
    assert checks["agenda.ends"]["ready"] is True


async def test_items_without_an_end_are_named(env: Env) -> None:
    h = env.writer()
    async with env.client() as c:
        await add(c, h, title="Doors", kind="doors", starts_at=at(-60))
        await add(c, h, title="Raffle", kind="ceremony", starts_at=at(200))
        await add(c, h, title="Opening words", kind="other", starts_at=at(10))
        await add(c, h, title="Quiz night", kind="activity", starts_at=at(100), visibility="crew")
        await add(c, h, title="Dinner", kind="meal", starts_at=at(60), ends_at=at(120))
        gone = await add(c, h, title="Gone", kind="meal", starts_at=at(300))
        r = await c.post(f"/api/agenda/items/{gone['id']}/cancel", json={"revision": 1}, headers=h)
        assert r.status_code == 200, r.text
    checks = await _checks(env)
    assert checks["agenda.items"]["ready"] is True
    ends = checks["agenda.ends"]
    assert ends["ready"] is False and ends["severity"] == "minor"
    assert ends["text"] == "Two items have no end time"
    assert ends["why"] == "Opening words and Quiz night."
    # The crew item is named, so only those who see crew items see the row.
    assert ends["read_right"] == "agenda.crew.read"
    assert ends["fix"]["label"] == "Fix the times"


async def test_every_end_set_is_ready(env: Env) -> None:
    h = env.writer()
    async with env.client() as c:
        await add(c, h, title="Dinner", kind="meal", starts_at=at(60), ends_at=at(120))
        await add(c, h, title="Doors", kind="doors", starts_at=at(-60))
    checks = await _checks(env)
    assert checks["agenda.items"]["ready"] and checks["agenda.ends"]["ready"]


async def test_only_admin_and_known_events(env: Env) -> None:
    async with env.internal() as c:
        screen = ServiceIdentity("screen", KEY).headers("agenda")
        r = await c.get(URL, params={"tenant_id": "ev-a"}, headers=screen)
        assert r.status_code == 403 and r.json()["error"]["code"] == "service_forbidden"
        r = await c.get(URL, params={"tenant_id": "ev-gone"}, headers=ADMIN.headers("agenda"))
        assert r.status_code == 404
