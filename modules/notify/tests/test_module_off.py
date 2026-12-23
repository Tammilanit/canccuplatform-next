"""Notifications switched off for an event (#745, contracts/notify.md, Feature flags): its pages
say it is not at this event, no push goes out, and switched on again everything is as it was."""

from __future__ import annotations

from typing import Any

import pytest
from conftest import Env
from test_dm import DISCORD, DM_ON, bound, choose, dms, invite
from test_status import status
from topics import play, reminder, schedule

from lanstage_notify import delivery

OFF = {"notify.enabled": False}


def switch(env: Env, flags: dict[str, bool]) -> None:
    env.contexts["ev-a"]["flags"] = flags


async def get(env: Env, path: str, headers: dict[str, str] | None = None) -> Any:
    async with env.client() as c:
        return await c.get(path, headers=headers or {})


async def statuses(env: Env) -> list[str]:
    async with env.db.tenant("ev-a") as conn:
        rows = await conn.fetch("SELECT status FROM notify_deliveries ORDER BY id")
    return [r["status"] for r in rows]


@pytest.mark.parametrize("path", ["/admin/topics", "/admin/topics/new", "/admin/topics/advanced"])
async def test_its_pages_say_it_is_not_at_this_event(env: Env, path: str) -> None:
    switch(env, OFF)
    r = await get(env, path, env.admin())
    assert r.status_code == 404
    assert "Notifications is not at this event" in r.text
    assert "text/html" in r.headers["content-type"]


async def test_a_guest_gets_the_same_page_and_the_look_still_loads(env: Env) -> None:
    switch(env, OFF)
    r = await get(env, "/admin/topics")
    assert r.status_code == 404 and "Notifications is not at this event" in r.text
    assert (await get(env, "/static/notify.css")).status_code == 200


async def test_on_again_or_never_saved_the_pages_are_as_before(env: Env) -> None:
    switch(env, OFF)
    assert (await get(env, "/admin/topics", env.admin())).status_code == 404
    switch(env, {"notify.enabled": True})
    assert (await get(env, "/admin/topics", env.admin())).status_code == 200
    switch(env, {})
    assert (await get(env, "/admin/topics", env.admin())).status_code == 200


async def test_the_front_door_and_check_in_stay(env: Env) -> None:
    # The hub and the check-in are served here but are not the Notifications part.
    switch(env, OFF)
    front = await get(env, "/")
    assert front.status_code == 200 and "not at this event" not in front.text
    assert (await get(env, "/check-in")).status_code != 404


async def test_a_test_to_the_crew_is_refused(env: Env) -> None:
    await env.register(schedule())
    await env.subscribe("crew-phone", headers=env.rights.sign_in("u_crew"))
    switch(env, OFF)
    async with env.client() as c:
        r = await c.post("/api/notify/test/crew", headers=env.admin())
        page = await c.post("/admin/topics/crew-test", headers=env.admin())
    assert r.status_code == 409 and r.json()["error"]["code"] == "module_off"
    assert page.status_code == 404
    assert env.push.received == [] and env.crew.asked == []


async def test_subscriptions_stay_and_status_still_answers(env: Env) -> None:
    switch(env, OFF)
    assert (await env.subscribe("g1")).status_code == 201
    async with env.db.tenant("ev-a") as conn:
        assert await conn.fetchval("SELECT count(*) FROM notify_subscriptions") == 1
    # Admin reads it for the control center and the Modules card while the part is off.
    assert (await status(env)).status_code == 200


async def test_an_event_from_another_module_pushes_nothing_while_off(env: Env) -> None:
    await env.register(schedule())
    await env.subscribe("g1")
    switch(env, OFF)
    await env.emit("ev-a", "agenda.reminder.triggered", reminder(), id="r1")
    assert env.push.received == [] and await statuses(env) == []
    async with env.db.tenant("ev-a") as conn:
        assert await conn.fetchval("SELECT count(*) FROM notify_notifications") == 0
    switch(env, {"notify.enabled": True})
    await env.emit("ev-a", "agenda.reminder.triggered", reminder(), id="r2")
    assert len(env.push.to("g1")) == 1


async def test_a_push_due_when_it_went_off_is_dropped_not_sent_late(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    await env.register(schedule())
    await env.subscribe("g1")

    async def crashed(*_: Any, **__: Any) -> int:
        raise RuntimeError("the sender died after the plan committed")

    with monkeypatch.context() as m:
        m.setattr(delivery, "deliver", crashed)
        await env.emit("ev-a", "agenda.reminder.triggered", reminder())
    assert await statuses(env) == ["pending"]
    switch(env, OFF)
    assert await delivery.tick(env.deps) == 0
    assert await statuses(env) == ["skipped"] and env.push.received == []
    async with env.db.platform() as conn:
        assert await conn.fetch("SELECT * FROM notify_delivery_tenants") == []
    switch(env, {})
    assert await delivery.tick(env.deps) == 0 and env.push.received == []


async def test_no_dm_is_asked_while_the_discord_bot_is_off(env: Env) -> None:
    # The bot switched off sends nothing for the event (contracts/bot.md, Feature flags).
    env.users.discord["u_a"] = DISCORD
    await env.register(play())
    await env.subscribe("a1", env.rights.sign_in("u_a"), {"play": {"personal": True}})
    await choose(env, "u_a", DM_ON)
    await bound(env)
    switch(env, {"bot.enabled": False})
    await invite(env, 1)
    assert dms(env) == [] and len(env.push.to("a1")) == 1
    switch(env, {})
    await invite(env, 2)
    assert len(dms(env)) == 1
