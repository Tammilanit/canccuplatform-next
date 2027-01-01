"""`/finals`' one switch (#1722 on #1729's): the Finals tab's In Discord switch, the bot setting
`finals_command`, puts `/finals` in the event's server and takes it out again at once, and the
channel posts follow the same switch. Off by default; `finals.enabled` off or no connection
takes `/finals` out whatever the switch."""

from __future__ import annotations

import asyncio
from typing import Any

from conftest import SHARED_ID, Env
from crew import World
from finals_command_world import LEAD, SWITCH, app, finals, world
from finals_fake import ADDRESS, KEY, FakeApp
from finals_world import signup
from finals_world import world as posts_world
from lanstage_kit import Event, new_id
from lanstage_kit.testing.discord import FakeGuild
from test_guild import bound

from lanstage_bot import commands, guild, lifecycle
from lanstage_bot.finals_command import FINALS

__all__ = ["app", "world"]

FLAG = "finals.enabled"


async def settled() -> None:
    """The commands' write a save starts in the background."""
    await asyncio.gather(*guild._tasks)


async def switch(env: Env, on: bool) -> None:
    async with env.client() as c:
        r = await c.put(SWITCH, json={"command": on}, headers=env.rights.sign_in(*LEAD))
    assert r.status_code == 200, r.text
    await settled()


def changed(key: str) -> Event:
    data: dict[str, Any] = {"module": "bot", "keys": [key], "settings_version": 2}
    return Event(
        new_id(), "admin.settings.changed", 1, "2027-01-01T10:00:00Z", "admin", data, tenant="ev-a"
    )


def names(server: FakeGuild, env: Env) -> list[str]:
    return [c["name"] for c in server.commands[SHARED_ID]]


async def test_switched_off_it_answers_nothing_of_finals(
    env: Env, world: World, app: FakeApp
) -> None:
    await switch(env, False)
    assert env.deps.settings.values["finals_command"] is False
    assert await finals(world) == []
    assert world.text.startswith("/finals is not on at")
    assert app.seen == []


async def test_the_switch_puts_finals_in_the_server_and_takes_it_out_at_once(
    env: Env, app: FakeApp
) -> None:
    server = await bound(env)
    env.contexts["ev-a"]["flags"] = {FLAG: True}
    env.deps.commands = (FINALS,)
    await switch(env, False)
    assert names(server, env) == []
    await switch(env, True)
    assert names(server, env) == ["finals"]
    await switch(env, False)
    assert names(server, env) == []


async def test_finals_off_or_no_connection_takes_it_out_whatever_the_switch(
    env: Env, app: FakeApp
) -> None:
    server = await bound(env)
    ctx = env.contexts["ev-a"]
    ctx["flags"] = {FLAG: True}
    env.deps.commands = (FINALS,)
    await switch(env, True)
    ctx["flags"] = {FLAG: False}  # as tenants.flags.changed writes them again
    await commands.register(env.deps, ctx)
    assert names(server, env) == []
    ctx["flags"] = {FLAG: True}
    async with env.client() as c:
        lead = env.rights.sign_in(*LEAD)
        assert (await c.delete("/api/bot/finals/connection", headers=lead)).status_code == 204
        await settled()
        assert names(server, env) == []
        body = {"address": ADDRESS, "key": KEY}
        put = await c.put("/api/bot/finals/connection", json=body, headers=lead)
        assert put.status_code == 200, put.text
        await settled()
    assert names(server, env) == ["finals"]  # the switch stayed on: a new connection has it


async def test_admins_settings_form_moves_it_too(env: Env, app: FakeApp) -> None:
    server = await bound(env)
    env.contexts["ev-a"]["flags"] = {FLAG: True}
    env.deps.commands = (FINALS,)
    await switch(env, False)
    env.deps.settings.values["finals_command"] = True  # saved in admin's Settings form
    await lifecycle.on_settings(env.deps, changed("finals_command"))
    assert names(server, env) == ["finals"]
    env.deps.settings.values["finals_command"] = False
    await lifecycle.on_settings(env.deps, changed("finals_show"))
    assert names(server, env) == ["finals"]  # another key: nothing written


async def test_admin_away_writes_nothing_and_says_failed(env: Env, app: FakeApp) -> None:
    server = await bound(env)
    env.contexts["ev-a"]["flags"] = {FLAG: True}
    env.deps.commands = (FINALS,)
    await switch(env, True)
    env.deps.settings.down = True
    await commands.register(env.deps, env.contexts["ev-a"], force=True)
    assert names(server, env) == ["finals"]  # the switch is unknown: the set stays as it was
    [row] = await env.fetch("ev-a", "SELECT commands_status, commands_error_code FROM bot_bindings")
    assert tuple(row) == ("failed", "internal_error")


async def test_the_posts_and_finals_follow_the_same_switch(env: Env) -> None:
    w = await posts_world(env, command=False)
    env.contexts["ev-a"]["flags"] = {FLAG: True}
    env.deps.commands = (FINALS,)
    server = next(iter(env.discord.guilds.values()))
    await w.step(signup(5))
    await commands.register(env.deps, env.contexts["ev-a"])
    assert w.posts() == [] and names(server, env) == []
    await switch(env, True)
    assert w.settings.values["finals_command"] is True and names(server, env) == ["finals"]
    await w.step(signup(6, name="Spring Cup", id=2))
    assert len(w.posts()) == 1
    await switch(env, False)
    await w.step(signup(7, name="Summer Cup", id=3))
    assert len(w.posts()) == 1 and names(server, env) == []
