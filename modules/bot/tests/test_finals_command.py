"""`/finals` (#1722): the legacy bot's command at 12f2b03 on the framework, against a fake mini
tourney behind the bot's real client. Each test is the legacy tests/bot/test_finals_cog.py test of
the same name (the table in #1722's PR); the ones after the last legacy test are new."""

from __future__ import annotations

from dataclasses import replace
from typing import Any

import pytest
from conftest import SHARED_ID, Env
from crew import PLAYER, World, buttons, click, make_world, slash, submit
from finals_build import stage
from finals_fake import ADDRESS, KEY, LINK, FakeApp
from test_guild import bound

from lanstage_bot import commands, finals_command

FLAG = "finals.enabled"
LABEL = "Open The Finals Tourney"
SEASON = {
    "id": "1",
    "name": "Winter Cup",
    "state": "register",
    "mode": "individual",
    "format": "nine",
    "registered": 5,
    "capacity": 27,
    "champion": None,
}
LEAD = ("u_lead", "bot.settings.write")
NONE: dict[str, list[str]] = {"parse": []}


@pytest.fixture
async def app(env: Env) -> FakeApp:
    fake = FakeApp(status=dict(SEASON))
    env.deps.finals = fake.client()
    async with env.client() as c:
        headers = env.rights.sign_in(*LEAD)
        r = await c.put(
            "/api/bot/finals/connection", json={"address": ADDRESS, "key": KEY}, headers=headers
        )
        assert r.status_code == 200, r.text
        r = await c.put("/api/bot/finals/command", json={"on": True}, headers=headers)
        assert r.status_code == 200, r.text
    fake.seen.clear()
    return fake


@pytest.fixture
def world(env: Env, app: FakeApp) -> World:
    return make_world(env, {FLAG: True})


def member(data: dict[str, Any], **changes: Any) -> dict[str, Any]:
    """The interaction as another member: `nick`, `username`, `global_name`, `roles`."""
    m = data["member"]
    user = {**m["user"], **{k: v for k, v in changes.items() if k in ("username", "global_name")}}
    rest = {k: v for k, v in changes.items() if k in ("nick", "roles")}
    return {**data, "member": {**m, **rest, "user": user}}


def calls(app: FakeApp, method: str) -> list[str]:
    return [r.url.path for r in app.seen if r.method == method]


def said(world: World) -> dict[str, Any]:
    """A new private message the step answered with at once (Discord's type 4)."""
    answer = world.answers[-1]
    assert answer["type"] == 4 and answer["data"]["flags"] == 64
    data: dict[str, Any] = answer["data"]
    return data


def assert_link(world: World) -> None:
    shown = world.shown
    link = shown["components"][-1]["components"][-1]
    assert (link["label"], link["style"], link["url"]) == (LABEL, 5, LINK)
    assert LINK not in world.text and "http" not in world.text
    assert shown["allowed_mentions"] == NONE and shown["flags"] == 64


async def finals(world: World, **who: Any) -> list[str]:
    data = slash("finals")
    await world.run(member(data, **who) if who else data)
    assert world.answers[0] == {"type": 5, "data": {"flags": 64}}
    return list(buttons(world.shown)) if world.shown.get("components") else []


async def press(world: World, label: str, **who: Any) -> None:
    data = click(buttons(world.shown)[label]["custom_id"])
    await world.run(member(data, **who) if who else data)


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
    await press(world, "Register", nick="[TL] Glyzer the very long nickname")
    assert app.entries[PLAYER]["name"] == "TL Glyzer the very"
    assert said(world)["content"] == "✅ Signed up as **TL Glyzer the very**."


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


# New in #1722.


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
