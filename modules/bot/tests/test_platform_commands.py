"""The platform guild's `/platform` command (#1417; contracts/bot.md, The platform guild): the
binding is committed with the command write pending, and a write Discord refuses is tried again
until it goes (AGENTS.md: a write that spans two places)."""

from __future__ import annotations

from dataclasses import replace
from typing import Any

import pytest

from conftest import SHARED_ID, Env
from lanstage_kit.testing.discord import FakeGuild
from test_alerts_discord import alerting
from test_bind import bind
from test_platform_alerts import superadmin
from trial import FLAG, TRIAL

from lanstage_bot import commands, platform_commands


def platform_guild(env: Env) -> tuple[FakeGuild, dict[str, str]]:
    guild = env.discord.add_guild("Platform crew", bots=[SHARED_ID])
    channel = env.discord.add_channel(guild.id, "platform-alerts")
    return guild, {"guild_id": guild.id, "alerts_channel_id": channel}


def refuse_commands(env: Env, guild: FakeGuild) -> None:
    path = f"/applications/{SHARED_ID}/guilds/{guild.id}/commands"
    env.discord.fail_next(503, path=path, method="PUT")


def names(guild: FakeGuild) -> list[str]:
    return [c["name"] for c in guild.commands.get(SHARED_ID, [])]


async def pending(env: Env) -> list[tuple[str, bool]]:
    rows = await env.fetch(None, "SELECT guild_id, wanted FROM bot_platform_commands")
    return [(r["guild_id"], r["wanted"]) for r in rows]


async def test_a_refused_registration_is_tried_again_until_it_goes(env: Env) -> None:
    guild, body = platform_guild(env)
    refuse_commands(env, guild)
    async with superadmin(env) as client:
        put = await client.put("/api/bot/platform/binding", json=body)
    assert put.status_code == 200 and put.json()["commands_registered"] is False
    assert names(guild) == [] and await pending(env) == [(guild.id, True)]
    await platform_commands.sweep(env.deps)
    assert names(guild) == ["platform"] and await pending(env) == []


async def test_the_old_guild_and_a_cleared_one_lose_the_command_later_if_not_at_once(
    env: Env,
) -> None:
    old, body = platform_guild(env)
    new, moved = platform_guild(env)
    async with superadmin(env) as client:
        await client.put("/api/bot/platform/binding", json=body)
        refuse_commands(env, old)
        await client.put("/api/bot/platform/binding", json=moved)
        assert names(old) == ["platform"] and await pending(env) == [(old.id, False)]
        await platform_commands.sweep(env.deps)
        assert names(old) == [] and names(new) == ["platform"]
        refuse_commands(env, new)
        assert (await client.delete("/api/bot/platform/binding")).status_code == 204
    assert await pending(env) == [(new.id, False)]
    await platform_commands.sweep(env.deps)
    assert names(new) == [] and await pending(env) == []


async def test_the_shared_clients_sender_sweeps_once_a_minute(env: Env) -> None:
    guild, body = platform_guild(env)
    refuse_commands(env, guild)
    async with superadmin(env) as client:
        await client.put("/api/bot/platform/binding", json=body)
    a = await alerting(env)
    refuse_commands(env, guild)
    await a.tick()
    assert names(guild) == []
    await a.tick()  # within the minute: not asked again
    assert names(guild) == []
    a.clock.now += platform_commands.SWEEP
    await a.tick()
    assert names(guild) == ["platform"]


async def test_an_owed_removal_spares_an_event_that_binds_the_guild_meanwhile(env: Env) -> None:
    """The event's commands share the path of the shared bot's `/platform`: the removal owed
    to the guild the platform left must not overwrite them once an event holds it."""
    user = env.discord.add_user("Organiser")
    env.users.discord_ids["u_org"] = user.id
    left = env.discord.add_guild("Demo Community", bots=[SHARED_ID], owner_id=user.id)
    channel = env.discord.add_channel(left.id, "platform-alerts")
    _, moved = platform_guild(env)
    async with superadmin(env) as client:
        await client.put(
            "/api/bot/platform/binding", json={"guild_id": left.id, "alerts_channel_id": channel}
        )
        refuse_commands(env, left)
        await client.put("/api/bot/platform/binding", json=moved)
    assert await pending(env) == [(left.id, False)]
    assert "Discord server connected" in (await bind(env, user, left)).text
    env.contexts["ev-a"]["flags"] = {FLAG: True}
    env.contexts["ev-a"]["flags_version"] = 2
    await commands.register(replace(env.deps, commands=(TRIAL,)), env.contexts["ev-a"])
    assert names(left) == ["trial"]
    await platform_commands.sweep(env.deps)
    assert names(left) == ["trial"] and await pending(env) == []


async def test_a_removal_in_a_guild_the_bot_has_left_is_settled(env: Env) -> None:
    """Discord answers 403 Missing Access or 404 Unknown Guild there: there is nothing left to
    take the command off, so the removal is not tried every minute forever."""
    old, body = platform_guild(env)
    gone, moved = platform_guild(env)
    async with superadmin(env) as client:
        await client.put("/api/bot/platform/binding", json=body)
        old.bots.discard(SHARED_ID)  # the 403 path
        await client.put("/api/bot/platform/binding", json=moved)
        assert await pending(env) == []
        env.discord.fail_next(
            404, path=f"/applications/{SHARED_ID}/guilds/{gone.id}/commands", method="PUT"
        )
        assert (await client.delete("/api/bot/platform/binding")).status_code == 204
    assert await pending(env) == []


async def test_a_registration_refused_with_403_stays_owed(env: Env) -> None:
    guild, body = platform_guild(env)
    path = f"/applications/{SHARED_ID}/guilds/{guild.id}/commands"
    env.discord.fail_next(403, path=path, method="PUT")
    async with superadmin(env) as client:
        put = await client.put("/api/bot/platform/binding", json=body)
    assert put.json()["commands_registered"] is False
    assert await pending(env) == [(guild.id, True)]


async def test_a_failed_settle_still_answers_and_audits_the_binding(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The binding has committed when the command write breaks (here a database call): the
    request answers for it and audits it, and the sweep writes the command later."""
    guild, body = platform_guild(env)
    real = platform_commands._write

    async def broken(*args: Any) -> bool:
        raise ConnectionError("connection reset")

    monkeypatch.setattr(platform_commands, "_write", broken)
    async with superadmin(env) as client:
        put = await client.put("/api/bot/platform/binding", json=body)
        assert put.status_code == 200 and put.json()["commands_registered"] is False
        assert (await client.delete("/api/bot/platform/binding")).status_code == 204
    actions = [e["action"] for e in env.audit.entries]
    assert actions == ["bot.platform_binding.set", "bot.platform_binding.cleared"]
    assert await pending(env) == [(guild.id, False)]
    monkeypatch.setattr(platform_commands, "_write", real)
    await platform_commands.sweep(env.deps)
    assert await pending(env) == []
