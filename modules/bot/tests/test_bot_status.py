"""`GET /internal/bot/status` (contracts/bot.md, The event's connection; #745): the Discord bot
row of admin's Modules card says whether the bot is on the event's server and connected."""

from __future__ import annotations

from typing import Any

import httpx
from conftest import SHARED_ID, Env
from lanstage_kit import ServiceIdentity

KEY = b"k" * 32
READY = {"status": "ready", "error_code": None, "since": "2026-11-27T10:00:00Z"}


async def get(env: Env, who: str = "admin") -> Any:
    transport = httpx.ASGITransport(app=env.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://bot:8080") as c:
        return await c.get(
            "/internal/bot/status",
            params={"tenant_id": "ev-a"},
            headers=ServiceIdentity(who, KEY).headers("bot"),
        )


async def test_a_bound_event_on_a_ready_client_is_connected(env: Env) -> None:
    await env.deps.board.publish(SHARED_ID, READY, {"id": "100000000000000004", "name": "Bot"})
    await env.sql(
        "ev-a",
        "INSERT INTO bot_bindings (guild_id, guild_name, application_id) VALUES ($1, 'G', $2)",
        "100000000000000009",
        SHARED_ID,
    )
    r = await get(env)
    assert r.status_code == 200
    assert r.json() == {"client": "ready", "guild_bound": True}


async def test_an_event_with_no_server_says_so(env: Env) -> None:
    r = await get(env)
    assert r.json() == {"client": "connecting", "guild_bound": False}


async def test_only_admin_may_read_it(env: Env) -> None:
    r = await get(env, who="screen")
    assert (r.status_code, r.json()["error"]["code"]) == (403, "service_forbidden")
