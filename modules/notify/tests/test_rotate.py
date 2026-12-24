"""A browser that rotates its push subscription keeps its alerts (contracts/notify.md, Web Push,
Manage; #1578): the service worker's `pushsubscriptionchange` hands the new endpoint and keys to
`PATCH /api/notify/subscriptions/{id}` with the token, and the subscription stays itself: its id,
token, owner and switches."""

from __future__ import annotations

from typing import Any

import httpx

from conftest import Env
from topics import play, reminder, schedule


def bearer(token: str) -> dict[str, str]:
    return {"authorization": f"Bearer {token}"}


async def rotate(
    env: Env, sub: dict[str, Any], to: str, headers: dict[str, str] | None = None
) -> httpx.Response:
    async with env.client() as c:
        return await c.patch(
            f"/api/notify/subscriptions/{sub['id']}",
            json={"push": env.push.browser(to).subscription()},
            headers=headers if headers is not None else bearer(sub["subscription_token"]),
        )


async def test_a_rotated_subscription_keeps_its_id_token_and_switches(env: Env) -> None:
    await env.register(schedule())
    sub = (await env.subscribe("g1", preferences={"schedule": {"event": False}})).json()
    moved = await rotate(env, sub, "g1-new")
    assert moved.status_code == 200, moved.text
    assert moved.json()["id"] == sub["id"]
    assert moved.json()["preferences"]["schedule"]["event"] is False
    async with env.client() as c:
        url = f"/api/notify/subscriptions/{sub['id']}"
        assert (await c.get(url, headers=bearer(sub["subscription_token"]))).status_code == 200
    async with env.db.tenant("ev-a") as conn:
        assert await conn.fetchval("SELECT count(*) FROM notify_subscriptions") == 1


async def test_pushes_go_to_the_new_endpoint_only(env: Env) -> None:
    await env.register(schedule())
    sub = (await env.subscribe("g1")).json()
    assert (await rotate(env, sub, "g1-new")).status_code == 200
    await env.emit("ev-a", "agenda.reminder.triggered", reminder())
    assert env.push.to("g1") == [] and len(env.push.to("g1-new")) == 1


async def test_a_member_s_rotated_subscription_stays_theirs_signed_out(env: Env) -> None:
    await env.register(play())
    member = env.rights.sign_in("u_a")
    sub = (await env.subscribe("u1", member, {"play": {"personal": True}})).json()
    moved = await rotate(env, sub, "u1-new")  # the worker has no session, only the token
    assert moved.status_code == 200, moved.text
    assert moved.json()["kind"] == "user"
    assert moved.json()["preferences"]["play"]["personal"] is True


async def test_rotating_needs_the_owner(env: Env) -> None:
    await env.register(schedule())
    mine = (await env.subscribe("g1")).json()
    theirs = (await env.subscribe("g2")).json()
    wrong = bearer(theirs["subscription_token"])
    assert (await rotate(env, mine, "g1-new", wrong)).status_code == 404
    assert (await rotate(env, mine, "g1-new", {})).status_code == 404


async def test_an_endpoint_another_subscription_holds_is_refused(env: Env) -> None:
    await env.register(schedule())
    mine = (await env.subscribe("g1")).json()
    await env.subscribe("g2")
    taken = await rotate(env, mine, "g2")
    assert taken.status_code == 409 and taken.json()["error"]["code"] == "subscription_exists"


async def test_a_bad_push_or_an_empty_change_is_refused(env: Env) -> None:
    await env.register(schedule())
    sub = (await env.subscribe("g1")).json()
    url = f"/api/notify/subscriptions/{sub['id']}"
    async with env.client() as c:
        for body in ({}, {"push": {"endpoint": "http://10.0.0.1/x", "keys": {}}}):
            r = await c.patch(url, json=body, headers=bearer(sub["subscription_token"]))
            assert r.status_code == 400, (body, r.text)
