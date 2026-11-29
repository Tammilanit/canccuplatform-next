"""The install callback ends in words, never a raw 500 (#888): the state is spent by then, so a
platform service failing before the bind is `discord_unavailable` on `/bot/?bind=`, and a step
after the bind committed fails without undoing it."""

from __future__ import annotations

from typing import Any
from urllib.parse import parse_qs, urlsplit

import asyncpg
import httpx
import pytest
from canccu_kit import TenantsUnavailable
from conftest import SHARED_ID, Env
from test_bind import bind, callback, organiser, start, state_of

from canccu_bot import bind as bind_module


def went_to(r: Any) -> tuple[str, list[str]]:
    url = urlsplit(r.headers["location"])
    return f"{url.netloc}{url.path}", parse_qs(url.query).get("bind", [])


class UsersDown:
    async def discord_id(self, user_id: str) -> str | None:
        raise httpx.ConnectError("tenants restarts")


class TenantsDown:
    async def by_id(self, tenant_id: str) -> Any:
        raise TenantsUnavailable("tenants module unreachable: ConnectError")


async def test_a_users_read_that_fails_is_discord_unavailable(env: Env) -> None:
    env.contexts["ev-a"]["primary_hostname"] = "a.example.test"
    user, guild = organiser(env)
    env.deps.users = UsersDown()
    r = await bind(env, user, guild)
    assert r.status_code == 303
    assert went_to(r) == ("a.example.test/bot/", ["discord_unavailable"])
    assert await env.fetch("ev-a", "SELECT 1 FROM bot_bindings") == []


async def test_tenants_not_answering_the_callback_is_a_page(env: Env) -> None:
    user, guild = organiser(env)
    state = state_of(await start(env))
    code = env.discord.authorize(SHARED_ID, user.id, guild.id)
    env.deps.tenants = TenantsDown()  # type: ignore[assignment]
    r = await callback(env, {"state": state, "code": code})
    assert r.status_code == 503 and "Discord did not answer" in r.text


async def test_a_failure_after_the_bind_keeps_it(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    env.contexts["ev-a"]["primary_hostname"] = "a.example.test"

    async def broken(*args: Any, **kwargs: Any) -> None:
        raise asyncpg.PostgresConnectionError("the database restarts")

    monkeypatch.setattr(bind_module.commands, "register", broken)
    user, guild = organiser(env)
    r = await bind(env, user, guild)
    assert went_to(r) == ("a.example.test/bot/", ["ok"])
    [row] = await env.fetch("ev-a", "SELECT guild_id FROM bot_bindings")
    assert row["guild_id"] == guild.id
