"""`/finals` (#1722): the legacy bot's command at 12f2b03 on the framework, against a fake mini
tourney behind the bot's real client. Each test is the legacy tests/bot/test_finals_cog.py test of
the same name (the table in #1722's PR), or its nearest new one."""

from __future__ import annotations

import pytest
from crew import PLAYER, World, buttons, submit
from finals_command_world import LABEL, NONE, app, assert_link, calls, finals, press, said, world
from finals_fake import ADDRESS, FakeApp

__all__ = ["app", "world"]


async def test_finals_not_signed_up_shows_register(world: World, app: FakeApp) -> None:
    assert await finals(world) == ["Register", LABEL]
    assert world.text == "**Winter Cup**: registration open · 5/27 players"
    assert_link(world)
    link = next(r for r in app.seen if r.url.path == "/api/provider/links")
    assert link.read() == (
        b'{"discord_user_id":"' + PLAYER.encode() + b'","discord_username":"Demo Player",'
        b'"role_ids":[]}'
    )


async def test_finals_link_sends_display_name_without_nickname(world: World, app: FakeApp) -> None:
    await finals(world, nick=None, global_name="Global Player")
    link = next(r for r in app.seen if r.url.path == "/api/provider/links")
    assert b'"discord_username":"Global Player"' in link.read()


async def test_finals_link_sends_the_role_ids(world: World, app: FakeApp) -> None:
    await finals(world, roles=["111", "222"])
    link = next(r for r in app.seen if r.url.path == "/api/provider/links")
    assert b'"role_ids":["111","222"]' in link.read()


async def test_finals_signed_up_shows_cancel(world: World, app: FakeApp) -> None:
    app.entries[PLAYER] = {"id": "41", "name": "Demo Player", "team_id": None}
    assert await finals(world) == ["Withdraw registration", LABEL]
    assert "you're signed up as **Demo Player**" in world.text
    assert buttons(world.shown)["Withdraw registration"]["style"] == 4
    assert_link(world)


async def test_finals_team_mode_link_only(world: World, app: FakeApp) -> None:
    assert app.status is not None
    app.status |= {"mode": "teams", "capacity": 9}
    assert await finals(world) == [LABEL]
    assert "team sign-up is on the page" in world.text
    assert_link(world)
    assert calls(app, "GET") == ["/api/provider/status"]


@pytest.mark.parametrize("state", ["active", "finished"])
async def test_finals_not_registering_link_only(world: World, app: FakeApp, state: str) -> None:
    assert app.status is not None
    app.status |= {"state": state, "champion": {"name": "Reds", "players": []}}
    assert await finals(world) == [LABEL]
    assert_link(world)


async def test_finals_no_season(world: World, app: FakeApp) -> None:
    app.status, app.answer = None, None
    assert await finals(world) == [LABEL]
    assert world.text == "There is no finals season right now."
    assert_link(world)


async def test_finals_provider_down(world: World, app: FakeApp) -> None:
    app.down = True
    assert await finals(world) == []
    assert world.text == "⚠️ The finals service is not reachable right now. Try again later."


async def test_status_line_finished_champion(world: World, app: FakeApp) -> None:
    assert app.status is not None
    app.status |= {"state": "finished", "champion": {"name": "Reds", "players": []}}
    await finals(world)
    assert world.text == "**Winter Cup**: finished, champion **Reds**"


async def test_register_uses_sanitised_nick(world: World, app: FakeApp) -> None:
    await finals(world)
    await press(world, "Register", nick="[TL] Zephyr the very long nickname")
    assert app.entries[PLAYER]["name"] == "TL Zephyr the very"
    assert said(world)["content"] == "✅ Signed up as **TL Zephyr the very**."


async def test_register_already_signed_up(world: World, app: FakeApp) -> None:
    await finals(world)
    app.entries[PLAYER] = {"id": "41", "name": "Demo Player", "team_id": None}
    await press(world, "Register")
    assert said(world)["content"] == "You're already signed up for this season."


@pytest.mark.parametrize(
    ("code", "reason"),
    [("name_taken", "“Demo Player” is taken"), ("invalid_request", "Pick a name")],
)
async def test_register_name_problem_opens_modal(
    world: World, app: FakeApp, code: str, reason: str
) -> None:
    await finals(world)
    app.refuse["register"] = (409, code)
    await press(world, "Register")
    modal = world.answers[-1]
    assert modal["type"] == 9 and modal["data"]["title"] == "Finals sign-up"
    [field] = [row["components"][0] for row in modal["data"]["components"]]
    assert (field["label"], field["placeholder"], field["max_length"]) == (
        "Player name",
        reason,
        18,
    )


async def test_register_unusable_nick_opens_modal_without_call(world: World, app: FakeApp) -> None:
    await finals(world)
    await press(world, "Register", nick="🔥", username="🔥", global_name="🔥")
    modal = world.answers[-1]
    assert modal["type"] == 9
    assert modal["data"]["components"][0]["components"][0]["placeholder"] == (
        "Your server nickname can't be used"
    )
    assert calls(app, "POST") == ["/api/provider/links"]


async def test_register_falls_back_to_the_username(world: World, app: FakeApp) -> None:
    await finals(world)
    await press(world, "Register", nick="🔥", username="demo_player")
    assert app.entries[PLAYER]["name"] == "demo_player"


@pytest.mark.parametrize(
    ("code", "expected"),
    [
        ("registration_closed", "Registration is closed for this season."),
        ("no_season", "There is no finals season right now."),
    ],
)
async def test_register_closed_or_no_season(
    world: World, app: FakeApp, code: str, expected: str
) -> None:
    await finals(world)
    app.refuse["register"] = (409, code)
    await press(world, "Register")
    assert said(world)["content"] == expected


async def open_form(world: World, app: FakeApp) -> str:
    await finals(world)
    app.refuse["register"] = (409, "name_taken")
    await press(world, "Register")
    del app.refuse["register"]
    custom_id: str = world.answers[-1]["data"]["custom_id"]
    return custom_id


async def test_modal_submit_registers_and_reports_taken(world: World, app: FakeApp) -> None:
    form = await open_form(world, app)
    await world.run(submit(form, {"name": "  New  Name "}, message=True))
    assert app.entries[PLAYER]["name"] == "New Name"
    assert world.text == "✅ Signed up as **New Name**."
    app.entries["2"] = {"id": "9", "name": "Taken", "team_id": None}
    del app.entries[PLAYER]
    await world.run(submit(form, {"name": "Taken"}, message=True))
    assert world.text == "“Taken” is taken. Press Register again and pick another name."
    assert world.shown["flags"] == 64


async def test_modal_submit_empty_after_sanitise(world: World, app: FakeApp) -> None:
    form = await open_form(world, app)
    before = len(calls(app, "POST"))
    await world.run(submit(form, {"name": "🔥🔥"}, message=True))
    assert len(calls(app, "POST")) == before
    assert "can't be used" in world.text


async def withdraw_prompt(world: World, app: FakeApp) -> None:
    app.entries[PLAYER] = {"id": "41", "name": "Demo Player", "team_id": None}
    await finals(world)
    await press(world, "Withdraw registration")


async def test_cancel_ok_not_registered_and_started(world: World, app: FakeApp) -> None:
    await withdraw_prompt(world, app)
    await press(world, "Yes")
    assert calls(app, "DELETE") == [f"/api/provider/seasons/1/entries/by-discord/{PLAYER}"]
    assert world.text == "✅ You have withdrawn your registration."
    for code, needle in [
        ("not_registered", "You're not signed up for this season."),
        ("registration_closed", "The season has started; you can't withdraw now."),
    ]:
        await withdraw_prompt(world, app)
        app.refuse["cancel"] = (404, code)
        await press(world, "Yes")
        assert world.text == needle
        del app.refuse["cancel"]


async def test_withdraw_asks_before_delete(world: World, app: FakeApp) -> None:
    await withdraw_prompt(world, app)
    assert world.text == "Withdraw from **Winter Cup**?"
    shown = buttons(world.shown)
    assert [(k, b["style"]) for k, b in shown.items()] == [("Yes", 4), ("No", 2)]
    assert calls(app, "DELETE") == []


async def test_withdraw_yes_deletes_no_does_not(world: World, app: FakeApp) -> None:
    await withdraw_prompt(world, app)
    await press(world, "No")
    assert calls(app, "DELETE") == []
    assert world.shown["content"] == "Your registration is unchanged."
    assert world.shown["components"] == [] and world.shown["allowed_mentions"] == NONE
    await withdraw_prompt(world, app)
    await press(world, "Yes")
    assert len(calls(app, "DELETE")) == 1 and "withdrawn" in world.text


HOSTILE = "@everyone <@123> <@&456> see https://evil.example/x"


async def test_finals_hostile_payload_no_pings_no_foreign_links(world: World, app: FakeApp) -> None:
    assert app.status is not None
    app.status["name"] = HOSTILE
    app.link = "https://evil.example/#d=t"
    assert await finals(world) == ["Register"]
    assert world.shown["allowed_mentions"] == NONE
    assert "evil.example" not in world.text


async def test_finals_state_no_foreign_links(world: World, app: FakeApp) -> None:
    assert app.status is not None
    app.status["state"] = "paused https://evil.example/claim"
    await finals(world)
    assert world.text == "**Winter Cup**: paused · 5/27 players"


async def test_finals_keeps_public_url_in_text(world: World, app: FakeApp) -> None:
    assert app.status is not None
    app.status["name"] = f"Cup {ADDRESS}/?season=7"
    await finals(world)
    assert f"{ADDRESS}/?season=7" in world.text


async def test_withdraw_prompt_has_no_pings(world: World, app: FakeApp) -> None:
    assert app.status is not None
    app.status["name"] = HOSTILE
    await withdraw_prompt(world, app)
    assert world.text == "Withdraw from **@everyone <@123> <@&456> see **?"
    assert world.shown["allowed_mentions"] == NONE
