"""A browser that lost its subscription token turns alerts on again (contracts/notify.md, Web
Push; E12 A of the App track's plan): the same endpoint with the same `keys.auth`, which only that
browser holds, replaces the old subscription; anything else is still 409."""

from __future__ import annotations

from conftest import Env
from fakepush import Browser, b64
from topics import play, schedule


def bearer(token: str) -> dict[str, str]:
    return {"authorization": f"Bearer {token}"}


async def test_the_same_endpoint_and_secret_replace_a_lost_subscription(env: Env) -> None:
    await env.register(schedule())
    first = (await env.subscribe("g1")).json()
    again = await env.subscribe("g1")  # no token: the browser's storage was cleared
    assert again.status_code == 201, again.text
    renewed = again.json()
    assert renewed["id"] != first["id"]
    assert renewed["subscription_token"] != first["subscription_token"]
    async with env.client() as c:
        old = f"/api/notify/subscriptions/{first['id']}"
        assert (await c.get(old, headers=bearer(first["subscription_token"]))).status_code == 404
        new = f"/api/notify/subscriptions/{renewed['id']}"
        assert (await c.get(new, headers=bearer(renewed["subscription_token"]))).status_code == 200
    async with env.db.tenant("ev-a") as conn:
        assert await conn.fetchval("SELECT count(*) FROM notify_subscriptions") == 1


async def test_a_wrong_secret_does_not_take_the_endpoint(env: Env) -> None:
    await env.register(schedule())
    first = (await env.subscribe("g1")).json()
    real = env.push.browsers[env.push.browser("g1").endpoint]
    impostor = Browser(real.endpoint, real.private, auth=b64(b"b" * 16))
    async with env.client() as c:
        taken = await c.post("/api/notify/subscriptions", json={"push": impostor.subscription()})
        assert taken.status_code == 409, taken.text
        assert taken.json()["error"]["code"] == "subscription_exists"
        # Signed in as somebody else changes nothing: the secret is the proof, not a session.
        signed = await c.post(
            "/api/notify/subscriptions",
            json={"push": impostor.subscription()},
            headers=env.rights.sign_in("u_b"),
        )
        assert signed.status_code == 409
        kept = f"/api/notify/subscriptions/{first['id']}"
        assert (await c.get(kept, headers=bearer(first["subscription_token"]))).status_code == 200


async def test_a_member_s_lost_subscription_comes_back_as_theirs(env: Env) -> None:
    await env.register(play())
    member = env.rights.sign_in("u_a")
    first = (await env.subscribe("u1", member, {"play": {"personal": True}})).json()
    renewed = await env.subscribe("u1", member)
    assert renewed.status_code == 201
    assert renewed.json()["kind"] == "user" and renewed.json()["id"] != first["id"]


async def test_a_member_s_browser_subscribing_again_signed_out_keeps_its_owner(env: Env) -> None:
    # The same keys.auth proves it is the member's own browser, so the personal alerts go on
    # though the session is gone (an expired cookie, a sign-in on another hostname).
    await env.register(play())
    first = await env.subscribe("u1", env.rights.sign_in("u_a"), {"play": {"personal": True}})
    assert first.status_code == 201
    again = await env.subscribe("u1", None, {"play": {"personal": True}})
    assert again.status_code == 201, again.text
    renewed = again.json()
    assert renewed["kind"] == "user" and renewed["preferences"]["play"]["personal"] is True
    async with env.db.tenant("ev-a") as conn:
        assert await conn.fetchval("SELECT user_id FROM notify_subscriptions") == "u_a"


async def test_a_guest_s_browser_subscribing_again_stays_a_guest(env: Env) -> None:
    await env.register(play())
    await env.subscribe("g1")
    again = await env.subscribe("g1", None, {"play": {"personal": True}})
    assert again.status_code == 401
    assert again.json()["error"]["code"] == "sign_in_required"


async def test_somebody_else_s_token_is_refused(env: Env) -> None:
    await env.register(schedule())
    mine = (await env.subscribe("g1")).json()
    theirs = (await env.subscribe("g2")).json()
    url = f"/api/notify/subscriptions/{mine['id']}"
    wrong = bearer(theirs["subscription_token"])
    async with env.client() as c:
        assert (await c.get(url, headers=wrong)).status_code == 404
        assert (await c.patch(url, json={"preferences": {}}, headers=wrong)).status_code == 404
        assert (await c.delete(url, headers=wrong)).status_code == 404
        claim = await c.post(f"{url}/claim", headers={**env.rights.sign_in("u_a"), **wrong})
        assert claim.status_code == 404
        assert (await c.get(url, headers=bearer(mine["subscription_token"]))).status_code == 200
