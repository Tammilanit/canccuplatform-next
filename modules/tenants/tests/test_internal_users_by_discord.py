"""`GET /internal/tenants/users/by-discord/{discord_user_id}` (additive, #1733): the platform user
of a Discord account, for the bot only, so a Finals player with an account here is told through
Notify and one without through a Discord message."""

from __future__ import annotations

import httpx
from conftest import SERVICE_KEY, Env
from lanstage_kit import SERVICE_HEADER, ServiceIdentity
from test_internal_users import ORG, admin

from lanstage_tenants.users import AdminUser, AdminUsers

DISCORD = "100000000000000001"
PATH = f"/internal/tenants/users/by-discord/{DISCORD}"


async def test_the_bot_reads_the_user_of_a_discord_account(env: Env) -> None:
    env.users.users[ORG] = AdminUser(ORG, "Organiser", DISCORD)
    async with env.module("bot") as c:
        r = await c.get(PATH)
    assert r.status_code == 200
    assert r.json() == {
        "id": ORG,
        "name": "Organiser",
        "discord_user_id": DISCORD,
        "privacy": {"memories_opt_in": False},
        "look": None,
    }


async def test_an_account_nobody_signed_in_with_or_a_malformed_id_is_404(env: Env) -> None:
    async with env.module("bot") as c:
        unknown = await c.get(PATH)
        malformed = await c.get("/internal/tenants/users/by-discord/not-a-snowflake")
    assert (unknown.status_code, unknown.json()["error"]["code"]) == (404, "not_found")
    assert (malformed.status_code, malformed.json()["error"]["code"]) == (404, "not_found")


async def test_only_the_bot_may_ask(env: Env) -> None:
    """Whether a Discord account has signed in here is the bot's to know, no other module's."""
    env.users.users[ORG] = AdminUser(ORG, "Organiser", DISCORD)
    async with env.module("notify") as c:
        r = await c.get(PATH)
    assert (r.status_code, r.json()["error"]["code"]) == (403, "service_forbidden")
    async with env.client("tenants:8080") as c:
        r = await c.get(PATH)
    assert (r.status_code, r.json()["error"]["code"]) == (401, "service_unauthenticated")


async def test_admin_down_is_503(env: Env) -> None:
    env.users.down = True
    async with env.module("bot") as c:
        r = await c.get(PATH)
    assert (r.status_code, r.json()["error"]["code"]) == (503, "unavailable")


async def test_the_admin_client_asks_admins_read_by_discord_account() -> None:
    seen: list[httpx.Request] = []
    body = {"id": ORG, "name": "Organiser", "discord_user_id": DISCORD, "look": None}
    path = f"/internal/admin/users/by-discord/{DISCORD}"
    identity = ServiceIdentity("tenants", SERVICE_KEY)
    http = admin({path: httpx.Response(200, json=body)}, seen)
    users = AdminUsers("http://admin:8080/", identity, http=http)
    assert await users.by_discord(DISCORD) == AdminUser(ORG, "Organiser", DISCORD)
    assert await users.by_discord("100000000000000009") is None
    assert str(seen[0].url) == f"http://admin:8080{path}"
    assert (
        ServiceIdentity("admin", SERVICE_KEY).verify(seen[0].headers[SERVICE_HEADER]) == "tenants"
    )
    # An answer for another account is no answer: the bot would tell the wrong person.
    other = {**body, "discord_user_id": "100000000000000002"}
    users = AdminUsers(
        "http://admin:8080", identity, http=admin({path: httpx.Response(200, json=other)}, [])
    )
    try:
        await users.by_discord(DISCORD)
    except httpx.HTTPError:
        return
    raise AssertionError("another account's user was taken as an answer")
