"""Admin's typed action Reconnect (#1304, contracts/bot.md, Reconnect): the event's own client
opens again on its next pool tick; the shared client, which every event shares, is not one event's
to reconnect."""

from __future__ import annotations

from typing import Any

import httpx
from conftest import Env
from lanstage_kit import ServiceIdentity

from lanstage_bot.lease import reconnect_key

KEY = b"k" * 32
OWN = "100000000000000003"


async def post(env: Env, tenant: str = "ev-a", who: str = "admin") -> Any:
    transport = httpx.ASGITransport(app=env.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://bot:8080") as c:
        return await c.post(
            "/internal/bot/client/reconnect",
            params={"tenant_id": tenant},
            json={"actor_user_id": "u_crew"},
            headers=ServiceIdentity(who, KEY).headers("bot"),
        )


async def own(env: Env, tenant: str = "ev-a") -> None:
    token = env.deps.secrets.seal("own-token-value", f"bot:token:{tenant}:{OWN}")
    await env.sql(
        tenant,
        "INSERT INTO bot_connections (mode, application_id, bot_token, client_secret,"
        " key_version, updated_at, updated_by, revision)"
        " VALUES ('own', $1, $2, NULL, 1, '2026-11-27T09:00:00Z', 'u_org', 1)",
        OWN,
        token,
    )


async def test_an_own_client_is_asked_to_reconnect(env: Env) -> None:
    await own(env)
    r = await post(env)
    assert r.status_code == 202
    assert r.json() == {"application_id": OWN}
    assert await env.keys.get(reconnect_key(OWN)) is not None


async def test_the_shared_client_is_not_one_events_to_reconnect(env: Env) -> None:
    r = await post(env)
    assert (r.status_code, r.json()["error"]["code"]) == (409, "shared_client")


async def test_only_admin_may_ask(env: Env) -> None:
    await own(env)
    r = await post(env, who="screen")
    assert (r.status_code, r.json()["error"]["code"]) == (403, "service_forbidden")
    assert await env.keys.get(reconnect_key(OWN)) is None


async def test_an_unknown_event_is_404(env: Env) -> None:
    r = await post(env, tenant="ev-nope")
    assert r.status_code == 404
