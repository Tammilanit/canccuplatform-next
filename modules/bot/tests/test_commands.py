"""Registering a guild's commands (contracts/bot.md, Slash commands per guild; O4 of the step 6
plan): exactly the commands whose flags are on, in one bulk overwrite, written only when the set
changed, by a hash per server, so a deploy across many servers stays within Discord's daily limit
on command writes."""

from __future__ import annotations

import asyncio
from dataclasses import replace
from typing import Any

from conftest import SHARED_ID, Env
from test_guild import bound, slow_discord
from trial import FLAG, TRIAL

from lanstage_bot import commands


def writes(env: Env, guild_id: str) -> int:
    path = f"/applications/{SHARED_ID}/guilds/{guild_id}/commands"
    return sum(1 for r in env.discord.requests if r.method == "PUT" and r.path == path)


async def state(env: Env) -> tuple[object, ...]:
    [row] = await env.fetch(
        "ev-a",
        "SELECT commands_status, commands_flags_version, commands_hash IS NOT NULL"
        " FROM bot_bindings",
    )
    return tuple(row)


async def test_only_the_commands_of_flags_that_are_on_are_written(env: Env) -> None:
    guild = await bound(env)
    d = replace(env.deps, commands=(TRIAL,))
    await commands.register(d, env.contexts["ev-a"])
    assert guild.commands[SHARED_ID] == []
    env.contexts["ev-a"]["flags"] = {FLAG: True}
    env.contexts["ev-a"]["flags_version"] = 2
    await commands.register(d, env.contexts["ev-a"])
    assert [c["name"] for c in guild.commands[SHARED_ID]] == ["trial"]
    assert guild.commands[SHARED_ID][0]["options"] == TRIAL.payload()["options"]
    assert await state(env) == ("registered", 2, True)


async def test_an_unchanged_set_is_not_written_again(env: Env) -> None:
    guild = await bound(env)
    d = replace(env.deps, commands=(TRIAL,))
    env.contexts["ev-a"]["flags"] = {FLAG: True}
    await commands.register(d, env.contexts["ev-a"])
    env.contexts["ev-a"]["flags"] = {FLAG: True, "pizza.orders": False}  # another flag moved
    env.contexts["ev-a"]["flags_version"] = 3
    await commands.register(d, env.contexts["ev-a"])
    assert writes(env, guild.id) == 1
    assert await state(env) == ("registered", 3, True)


async def test_a_failed_write_is_written_again_next_time(env: Env) -> None:
    guild = await bound(env)
    d = replace(env.deps, commands=(TRIAL,))
    env.contexts["ev-a"]["flags"] = {FLAG: True}
    env.discord.fail_next(429, path=f"/applications/{SHARED_ID}/guilds/{guild.id}/commands")
    await commands.register(d, env.contexts["ev-a"])
    [row] = await env.fetch("ev-a", "SELECT commands_status, commands_error_code FROM bot_bindings")
    assert tuple(row) == ("failed", "rate_limited")
    await commands.register(d, env.contexts["ev-a"])
    assert writes(env, guild.id) == 2
    assert [c["name"] for c in guild.commands[SHARED_ID]] == ["trial"]


async def test_an_archived_events_commands_go_whatever_the_flags_say(env: Env) -> None:
    guild = await bound(env)
    d = replace(env.deps, commands=(TRIAL,))
    env.contexts["ev-a"]["flags"] = {FLAG: True}
    await commands.register(d, env.contexts["ev-a"])
    env.contexts["ev-a"]["status"] = "archived"
    await commands.register(d, env.contexts["ev-a"])
    assert guild.commands[SHARED_ID] == []
    assert (await state(env))[0] == "removed"


async def test_an_admins_sync_writes_even_an_unchanged_set(env: Env) -> None:
    """For a guild whose commands someone removed by hand: the hash cannot see that."""
    guild = await bound(env)
    d = replace(env.deps, commands=(TRIAL,))
    env.contexts["ev-a"]["flags"] = {FLAG: True}
    await commands.register(d, env.contexts["ev-a"])
    guild.commands[SHARED_ID] = []
    await commands.register(d, env.contexts["ev-a"], force=True)
    assert writes(env, guild.id) == 2
    assert [c["name"] for c in guild.commands[SHARED_ID]] == ["trial"]


async def test_at_start_every_bound_guild_gets_the_current_set(env: Env) -> None:
    guild = await bound(env)
    env.contexts["ev-a"]["flags"] = {FLAG: True}
    d = replace(env.deps, commands=(TRIAL,))
    await commands.register_all(d)
    assert [c["name"] for c in guild.commands[SHARED_ID]] == ["trial"]
    await commands.register_all(d)  # a second container, or a restart: nothing changed
    assert writes(env, guild.id) == 1


async def test_containers_starting_together_write_a_new_set_once(env: Env) -> None:
    """Every container runs register_all at start and reads the old hash before any of them
    wrote: one of them writes the new version's set, the others leave it."""
    guild = await bound(env)
    env.contexts["ev-a"]["flags"] = {FLAG: True}
    slow_discord(env)
    d = replace(env.deps, commands=(TRIAL,))
    await asyncio.gather(*(commands.register_all(d) for _ in range(3)))
    assert writes(env, guild.id) == 1
    assert await state(env) == ("registered", 0, True)


async def test_a_failed_write_is_not_held_back_by_its_own_claim(env: Env) -> None:
    guild = await bound(env)
    env.discord.fail_next(503, path=f"/applications/{SHARED_ID}/guilds/{guild.id}/commands")
    ctx = env.contexts["ev-a"]
    await commands.register(env.deps, ctx)
    await commands.register(env.deps, ctx)
    assert writes(env, guild.id) == 2
    assert (await state(env))[0] == "registered"


async def test_a_set_that_changes_away_and_back_is_written_each_time(env: Env) -> None:
    """The claim ends with the recorded outcome: an admin trying a flag off, on, off within the
    claim's lifetime must not find the guild left on the old set."""
    guild = await bound(env)
    d = replace(env.deps, commands=(TRIAL,))
    ctx = env.contexts["ev-a"]
    for version, on in enumerate((False, True, False), start=1):
        ctx["flags"] = {FLAG: on}
        ctx["flags_version"] = version
        await commands.register(d, ctx)
    assert writes(env, guild.id) == 3
    assert guild.commands[SHARED_ID] == []


async def test_a_write_that_outlived_its_claim_leaves_the_next_claim_alone(env: Env) -> None:
    """A slow write past the claim's lifetime: another container has claimed the set since, and
    the first one's release must not free that claim (each call holds the claim as itself)."""
    guild = await bound(env)
    env.contexts["ev-a"]["flags"] = {FLAG: True}
    d = replace(env.deps, commands=(TRIAL,))
    real = env.deps.discord.as_bot
    entered: list[asyncio.Event] = [asyncio.Event(), asyncio.Event()]
    go: list[asyncio.Event] = [asyncio.Event(), asyncio.Event()]

    async def held(*args: Any, **kw: Any) -> Any:
        n = sum(e.is_set() for e in entered)
        entered[n].set()
        await go[n].wait()
        return await real(*args, **kw)

    env.deps.discord.as_bot = held  # type: ignore[method-assign]
    first = asyncio.create_task(commands.register(d, env.contexts["ev-a"]))
    await entered[0].wait()
    env.keys.now_ms += commands.CLAIM_TTL_MS + 1
    second = asyncio.create_task(commands.register(d, env.contexts["ev-a"]))
    await entered[1].wait()
    go[0].set()
    await first
    assert [k for k in env.keys.values if k.startswith(f"bot:commands:{guild.id}:")] != []
    go[1].set()
    await second
