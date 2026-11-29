"""A real bind (#879): the install callback checks the person Discord's OAuth answers for against
the signed-in admin's Discord id, read through the real `UsersReader` from the tenants module's
`GET /internal/tenants/users/{user_id}` (`UserInternal`), here a transport that answers as the
tenants module does."""

from __future__ import annotations

import httpx
from canccu_kit import SERVICE_HEADER, ServiceIdentity
from conftest import Env
from test_bind import bind

from canccu_bot.access import UsersReader

KEY = b"k" * 32


def tenants(users: dict[str, str], seen: list[httpx.Request]) -> UsersReader:
    """The tenants module's user read: `users` maps a user id to its Discord id."""

    def handle(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        user_id = request.url.path.removeprefix("/internal/tenants/users/")
        if user_id not in users:
            return httpx.Response(404, json={"error": {"code": "not_found", "message": "no"}})
        privacy = {"presence_opt_out": False, "memories_opt_in": False}
        body = {"id": user_id, "name": "Organiser", "discord_user_id": users[user_id]}
        return httpx.Response(200, json={**body, "privacy": privacy})

    http = httpx.AsyncClient(transport=httpx.MockTransport(handle))
    return UsersReader("http://tenants:8080", ServiceIdentity("bot", KEY), http=http)


async def test_the_signed_in_admins_own_discord_account_binds(env: Env) -> None:
    user = env.discord.add_user("Organiser")
    guild = env.discord.add_guild("Demo Community", owner_id=user.id)
    seen: list[httpx.Request] = []
    env.deps.users = tenants({"u_org": user.id}, seen)
    r = await bind(env, user, guild)
    assert r.status_code == 200 and "Discord server connected" in r.text
    [row] = await env.fetch("ev-a", "SELECT guild_id, bound_by FROM bot_bindings")
    assert tuple(row) == (guild.id, "u_org")
    [asked] = seen
    assert asked.url.path == "/internal/tenants/users/u_org"
    assert ServiceIdentity("tenants", KEY).verify(asked.headers[SERVICE_HEADER]) == "bot"


async def test_another_discord_account_is_refused(env: Env) -> None:
    user = env.discord.add_user("Organiser")
    stranger = env.discord.add_user("Stranger")
    guild = env.discord.add_guild("Demo Community", owner_id=stranger.id)
    env.deps.users = tenants({"u_org": user.id}, [])
    r = await bind(env, stranger, guild)
    assert "Another Discord account" in r.text
    assert await env.fetch("ev-a", "SELECT 1 FROM bot_bindings") == []


async def test_a_user_the_tenants_module_does_not_know_is_refused(env: Env) -> None:
    user = env.discord.add_user("Organiser")
    guild = env.discord.add_guild("Demo Community", owner_id=user.id)
    env.deps.users = tenants({}, [])
    r = await bind(env, user, guild)
    assert "Another Discord account" in r.text
    assert await env.fetch("ev-a", "SELECT 1 FROM bot_bindings") == []
