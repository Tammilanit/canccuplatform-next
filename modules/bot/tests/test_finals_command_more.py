"""`/finals` beyond the legacy command (#1722): a drawn player's team and a left-out player once
started, reserves and full, and Finnish. Its switch: test_finals_command_switch.py."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest
from crew import PLAYER, World, buttons
from finals_build import stage
from finals_command_world import LABEL, app, finals, press, said, world
from finals_fake import FakeApp

from lanstage_bot import finals_command
from lanstage_bot.finals_provider import FinalsProvider
from lanstage_bot.framework import Unreachable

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


def test_the_command() -> None:
    body = finals_command.FINALS.payload()
    assert body["name"] == "finals" and "options" not in body
    assert body["description_localizations"]["fi"]


HOSTILE = "@everyone <@123> <@&456> see https://evil.example/x"


async def test_hostile_team_and_teammate_names_ping_nobody_and_keep_no_link(
    world: World, app: FakeApp
) -> None:
    started(app, "1")
    assert app.answer is not None
    [team] = [t for t in app.answer["teams"] if str(t["id"]) == "1"]
    team["name"] = HOSTILE
    team["players"] = ["Haukka", f"Kettu {HOSTILE}"]
    await finals(world)
    assert world.shown["allowed_mentions"] == {"parse": []}
    assert "evil.example" not in world.text and "http" not in world.text
    assert " · You are in **@everyone <@123> <@&456> see" in world.text


@pytest.mark.parametrize("fails", ["entry", "season"])
async def test_a_failed_team_read_leaves_out_only_the_team_sentence(
    world: World, app: FakeApp, monkeypatch: pytest.MonkeyPatch, fails: str
) -> None:
    started(app, "1")
    if fails == "entry":
        app.refuse["entry"] = (500, "internal_error")
    else:

        async def down(self: FinalsProvider, season_id: str) -> dict[str, Any]:
            raise Unreachable()

        monkeypatch.setattr(FinalsProvider, "season", down)
    assert await finals(world) == [LABEL]
    assert world.text == "**Winter Cup**: in progress · 24/24 players"


async def test_a_register_that_breaks_unexpectedly_still_answers(
    world: World, app: FakeApp, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def broken(self: FinalsProvider, *args: Any) -> dict[str, Any]:
        raise RuntimeError("a bug")

    await finals(world)
    monkeypatch.setattr(FinalsProvider, "register", broken)
    await press(world, "Register")
    assert said(world)["content"] == "That did not work. Try again later."
