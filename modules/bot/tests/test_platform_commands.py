"""The platform guild's `/platform` command (#1417; contracts/bot.md, The platform guild): the
binding is committed with the command write pending, and a write Discord refuses is tried again
until it goes (AGENTS.md: a write that spans two places)."""

from __future__ import annotations

from conftest import SHARED_ID, Env
from lanstage_kit.testing.discord import FakeGuild
from test_alerts_discord import alerting
from test_platform_alerts import superadmin

from lanstage_bot import platform_commands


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
