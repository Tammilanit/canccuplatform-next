"""`/finals` beyond the legacy command (#1722): a drawn player's team and a left-out player once
started, reserves and full, Finnish, and its switch on the Finals tab, off by default."""

from __future__ import annotations

import asyncio
from dataclasses import replace
from typing import Any

import pytest
from conftest import SHARED_ID, Env
from crew import PLAYER, World, buttons
from finals_build import stage
from finals_command_world import FLAG, LABEL, LEAD, app, finals, press, said, world
from finals_fake import ADDRESS, KEY, FakeApp
from test_guild import bound

from lanstage_bot import commands, finals_command
from lanstage_bot.finals_provider import FinalsProvider

__all__ = ["app", "world"]


def started(app: FakeApp, team: str | None) -> None:
    assert app.status is not None
    app.status |= {"state": "active", "registered": 24, "capacity": 24}
    app.answer = stage("start")
    app.entries[PLAYER] = {"id": "41", "name": "Haukka", "team_id": team}


async def test_a_drawn_player_sees_their_team(world: World, app: FakeApp) -> None:
    started(app, "1")
    await finals(world)
    assert world.text == (
        "**Winter Cup**: in progress · 24/24 players"
        " · You are in **Team 1** with **Nuoska** and **Naali**"
    )


async def test_the_team_is_read_at_the_moment_never_kept(world: World, app: FakeApp) -> None:
    started(app, "1")
    await finals(world)
    app.entries[PLAYER]["team_id"] = "2"  # the game master swapped them
    await finals(world)
    assert "You are in **Team 2** with **Tiira**, **Kettu** and **Salama**" in world.text


async def test_a_player_left_out_did_not_fit(world: World, app: FakeApp) -> None:
    started(app, None)
    await finals(world)
    assert world.text.endswith(" · You did not fit this time")


async def test_someone_not_signed_up_sees_only_the_season(world: World, app: FakeApp) -> None:
    started(app, None)
    del app.entries[PLAYER]
    await finals(world)
    assert world.text == "**Winter Cup**: in progress · 24/24 players"


async def test_a_full_sign_up_takes_reserves(world: World, app: FakeApp) -> None:
    assert app.status is not None
    app.status["registered"] = 27
    assert await finals(world) == ["Register", LABEL]
    assert world.text.endswith("27/27 players · full, you can still sign up as a reserve")
    await press(world, "Register")
    assert said(world)["content"] == (
        "✅ Signed up as **Demo Player**. Sign-up is full, so you are a reserve:"
        " you play if a place opens."
    )


async def test_at_36_it_is_full(world: World, app: FakeApp) -> None:
    assert app.status is not None
    app.status["registered"] = 35
    await finals(world)
    app.status["registered"] = 36  # the last place went meanwhile
    await press(world, "Register")
    assert said(world)["content"] == "The season is full: all 36 places, reserves too, are taken."
    await finals(world)
    assert world.text.endswith("36/27 players · full")
    assert list(buttons(world.shown)) == [LABEL]


async def test_a_slow_status_after_closed_still_answers_in_time(
    world: World, app: FakeApp, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The status read behind "full" shares Register's deadline: late, it says only "closed"."""
    assert app.status is not None
    app.status["registered"] = 35
    await finals(world)
    app.status["registered"] = 36
    read = FinalsProvider.status

    async def slow(self: FinalsProvider) -> dict[str, Any] | None:
        await asyncio.sleep(0.4)
        return await read(self)

    monkeypatch.setattr(finals_command, "OPEN_DEADLINE_S", 0.2)
    monkeypatch.setattr(FinalsProvider, "status", slow)
    began = asyncio.get_running_loop().time()
    await press(world, "Register")
    assert asyncio.get_running_loop().time() - began < 0.35
    assert said(world)["content"] == "Registration is closed for this season."


async def test_finnish(world: World, app: FakeApp) -> None:
    world.outside.languages[PLAYER] = "fi"
    assert await finals(world) == ["Ilmoittaudu", "Avaa The Finals -turnaus"]
    assert world.text == "**Winter Cup**: ilmoittautuminen auki · 5/27 pelaajaa"


async def test_switched_off_it_answers_nothing_of_finals(
    env: Env, world: World, app: FakeApp
) -> None:
    async with env.client() as c:
        r = await c.put(
            "/api/bot/finals/command", json={"on": False}, headers=env.rights.sign_in(*LEAD)
        )
    assert r.status_code == 200 and r.json()["command"] is False
    assert await finals(world) == []
    assert world.text.startswith("/finals is not on at")
    assert app.seen == []


def test_the_command() -> None:
    body = finals_command.FINALS.payload()
    assert body["name"] == "finals" and "options" not in body
    assert body["description_localizations"]["fi"]


async def put_command(env: Env, on: bool) -> dict[str, Any]:
    async with env.client() as c:
        r = await c.put(
            "/api/bot/finals/command", json={"on": on}, headers=env.rights.sign_in(*LEAD)
        )
    assert r.status_code == 200, r.text
    body: dict[str, Any] = r.json()
    return body


async def test_off_by_default_and_the_switch_registers_it_in_the_server(
    env: Env, app: FakeApp
) -> None:
    guild = await bound(env)
    ctx = env.contexts["ev-a"]
    ctx["flags"] = {FLAG: True}
    d = replace(env.deps, commands=(finals_command.FINALS,))

    async def names() -> list[str]:
        await commands.register(d, ctx)
        return [c["name"] for c in guild.commands[SHARED_ID]]

    assert await names() == ["finals"]
    assert (await put_command(env, False))["command"] is False
    assert await names() == []
    await put_command(env, True)
    ctx["flags"] = {FLAG: False}  # Finals off at the event: no /finals either
    assert await names() == []
    ctx["flags"] = {FLAG: True}
    async with env.client() as c:
        r = await c.delete("/api/bot/finals/connection", headers=env.rights.sign_in(*LEAD))
        assert r.status_code == 204
        r = await c.put(
            "/api/bot/finals/connection",
            json={"address": ADDRESS, "key": KEY},
            headers=env.rights.sign_in(*LEAD),
        )
    assert r.json()["command"] is False  # a new connection starts with it off
    assert await names() == []


async def test_the_switch_needs_a_connection_and_the_settings_right(env: Env) -> None:
    async with env.client() as c:
        r = await c.put(
            "/api/bot/finals/command", json={"on": True}, headers=env.rights.sign_in(*LEAD)
        )
        assert (r.status_code, r.json()["error"]["code"]) == (409, "not_connected")
        r = await c.put(
            "/api/bot/finals/command",
            json={"on": True},
            headers=env.rights.sign_in("u_x", "bot.connection.read"),
        )
        assert r.status_code == 403
        r = await c.put(
            "/api/bot/finals/command", json={"on": "yes"}, headers=env.rights.sign_in(*LEAD)
        )
        assert r.status_code == 400
