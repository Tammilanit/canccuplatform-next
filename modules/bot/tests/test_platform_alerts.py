"""The alert buttons and `/platform` (#1303): Acknowledge and Mute act as the person through an
acting token for admin, on a message that never gets old; the platform binding is the
superadmin's."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any

import httpx
from conftest import NOW, SHARED_ID, SUPERADMIN, Env
from lanstage_kit import ACTING_HEADER
from test_framework import (
    CREW,
    STRANGER,
    Outside,
    World,
    click,
    interactions_with,
    run,
    world,
)
from test_guild import bound
from test_router import Recorder, router

from lanstage_bot.platform_command import PLATFORM

__all__ = ["world"]


@dataclass
class AdminToo(Outside):
    acts: list[tuple[str, str, str, Any]] = field(default_factory=list)

    async def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.host == "admin" and request.url.path.startswith("/api/admin/incidents"):
            body = request.read()
            self.acts.append(
                (request.method, request.url.path, request.headers[ACTING_HEADER], body)
            )
            return httpx.Response(200, json={"incident": {"id": "inc1"}})
        return await super().__call__(request)


def alert_button(w: World, step: str, age: timedelta) -> str:
    keys = interactions_with(w, PLATFORM)._d.components
    assert keys is not None
    return keys.make("ev-a", "platform", step, "inc1", NOW - age)


async def test_acknowledge_acts_as_the_person_and_answers_only_them(world: World) -> None:
    outside = AdminToo()
    world.outside = outside
    custom = alert_button(world, "ack", timedelta(hours=3))  # older than any other button may be
    await run(world, click(custom, user=CREW), interactions_with(world, PLATFORM))
    [(method, path, token, _)] = outside.acts
    assert (method, path, token) == ("POST", "/api/admin/incidents/inc1/ack", f"acting-{CREW}")
    assert world.answers[0] == {"type": 5, "data": {"flags": 64}}  # a new private message
    assert "Acked" in world.shown["content"]


async def test_mute_is_for_an_hour(world: World) -> None:
    outside = AdminToo()
    world.outside = outside
    custom = alert_button(world, "mute", timedelta(minutes=1))
    await run(world, click(custom, user=CREW), interactions_with(world, PLATFORM))
    [(_, path, _, body)] = outside.acts
    assert path == "/api/admin/incidents/inc1/mute" and b'"1h"' in body


async def test_someone_without_an_account_gets_the_sign_in_answer(world: World) -> None:
    outside = AdminToo()
    world.outside = outside
    custom = alert_button(world, "ack", timedelta(minutes=1))
    await run(world, click(custom, user=STRANGER), interactions_with(world, PLATFORM))
    assert outside.acts == []
    assert "sign" in str(world.shown).lower()


def superadmin(env: Env) -> httpx.AsyncClient:
    client = env.client(SUPERADMIN)
    client.headers.update(env.rights.sign_in("u_root", superadmin=True))
    return client


async def test_the_superadmin_binds_the_platform_guild(env: Env) -> None:
    guild = env.discord.add_guild("Platform crew", bots=[SHARED_ID])
    channel = env.discord.add_channel(guild.id, "platform-alerts")
    role = env.discord.add_role(guild.id, "Platform on duty")
    body = {"guild_id": guild.id, "alerts_channel_id": channel, "alert_role_id": role}
    async with superadmin(env) as client:
        put = await client.put("/api/bot/platform/binding", json=body)
        assert put.status_code == 200, put.text
        assert put.json()["commands_registered"] is True
        [command] = guild.commands[SHARED_ID]
        assert command["name"] == "platform"
        got = (await client.get("/api/bot/platform/binding")).json()["binding"]
        assert (got["guild_id"], got["alerts_channel_id"], got["alert_role_id"]) == (
            guild.id,
            channel,
            role,
        )
        assert (await client.delete("/api/bot/platform/binding")).status_code == 204
        assert (await client.get("/api/bot/platform/binding")).json()["binding"] is None
        assert guild.commands[SHARED_ID] == []
    actions = [e["action"] for e in env.audit.entries]
    assert actions == ["bot.platform_binding.set", "bot.platform_binding.cleared"]


async def test_the_binding_refuses_others_and_an_event_s_guild(env: Env) -> None:
    taken = await bound(env)
    channel = env.discord.add_channel(taken.id, "alerts")
    body = {"guild_id": taken.id, "alerts_channel_id": channel}
    async with env.client(SUPERADMIN) as client:
        client.headers.update(env.rights.sign_in("u_org", "admin.rights.write"))
        assert (await client.put("/api/bot/platform/binding", json=body)).status_code == 403
    async with env.client("a.example.test") as client:
        client.headers.update(env.rights.sign_in("u_root", superadmin=True))
        assert (await client.get("/api/bot/platform/binding")).status_code == 404
    async with superadmin(env) as client:
        put = await client.put("/api/bot/platform/binding", json=body)
        assert (put.status_code, put.json()["error"]["code"]) == (409, "guild_bound")
        other = env.discord.add_guild("Elsewhere")  # the bot is not in it
        elsewhere = {"guild_id": other.id, "alerts_channel_id": channel}
        put = await client.put("/api/bot/platform/binding", json=elsewhere)
        assert (put.status_code, put.json()["error"]["code"]) == (400, "bot_not_in_guild")


async def test_the_platform_guild_is_kept_and_its_interactions_go_to_platform(env: Env) -> None:
    guild = env.discord.add_guild("Platform crew", bots=[SHARED_ID])
    channel = env.discord.add_channel(guild.id, "platform-alerts")
    await env.platform_sql(
        "INSERT INTO bot_platform_binding (guild_id, alerts_channel_id, bound_by, bound_at)"
        " VALUES ($1, $2, 'u_root', $3)",
        guild.id,
        channel,
        NOW,
    )
    platform = Recorder()
    r, waits = router(env, handlers={"platform": platform})
    await r.dispatch("GUILD_CREATE", {"id": guild.id})
    await asyncio.sleep(0)
    assert waits == []  # no leaving
    asked = {"id": "100000000000000801", "token": "t1", "guild_id": guild.id, "type": 2}
    await r.dispatch("INTERACTION_CREATE", asked)
    await r.idle()
    assert [(event, data["id"]) for _, event, data in platform.seen] == [
        ("INTERACTION_CREATE", "100000000000000801")
    ]
    assert env.discord.interaction_answers == []
