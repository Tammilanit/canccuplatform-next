"""The Discord page's Channels, Check and Commands tabs (#765; mockups 03, 04 and 06 of the step 6
brief), read live from the fake Discord: each purpose bound, missing or not on with its pick list,
each feature's gaps with their whole fix, and the commands per feature with its switch."""

from __future__ import annotations

import html
from typing import Any

from conftest import SHARED_ID, Env
from fakes import FakeSettings
from lanstage_kit.page_check import page_problems
from test_purposes import EVERYDAY, MANAGER, put, server

from lanstage_bot.commands import COMMANDS
from lanstage_bot.perms import MANAGE_ROLES, PIN_MESSAGES


async def page(env: Env, path: str, headers: dict[str, str] | None = None) -> Any:
    async with env.client() as c:
        return await c.get(path, headers=headers or env.admin())


async def test_an_unbound_event_has_no_tabs_to_open(env: Env) -> None:
    for path in ("/channels", "/check", "/commands"):
        r = await page(env, path)
        assert (r.status_code, r.headers["location"]) == (303, "/bot/")


def row(text: str, purpose: str) -> str:
    return text.split(f'id="p-{purpose}"', 1)[1].split("</li>", 1)[0]


async def test_channels_is_one_list_per_section(env: Env) -> None:
    """Item 9 of #876: a row per purpose with its use, a wide picker and its chip; no Use."""
    guild = await server(env)
    env.contexts["ev-a"]["flags"] = {"pizza.enabled": True}
    news = env.discord.add_channel(guild.id, "announcements")
    assert (await put(env, "announcements", news)).status_code == 200
    r = await page(env, "/channels")
    assert r.status_code == 200
    assert page_problems(r.text) == []
    text = html.unescape(r.text)
    assert "lanstage-grid" not in text and "lanstage-card" not in text and ">Use<" not in text
    # Honest counts: the roles are counted, but never called purposes; what is off is apart.
    assert "<b>7 missing</b> · 1 set · pick one, or let the bot make them" in text
    assert "purposes" not in text.split("<main", 1)[1].split("data-bot-api", 1)[0]
    assert ">Create the 7 missing<" in text
    news_row = row(text, "announcements")
    assert ">Set<" in news_row and "Announcements and the run of show" in news_row
    assert f'value="{news}" selected>' in news_row
    # Landing on the placeholder would save null at once and unbind the purpose.
    assert '<option value="" disabled>Pick a channel…</option>' in news_row
    food = row(text, "food")
    assert ">Missing<" in food and "bot-pick--empty" in food
    assert '<option value="">Pick a channel…</option>' in food
    # Picking saves at once (with script; without, the page says it needs script, #1353).
    assert "data-bot-autosubmit" in food
    assert 'data-bot-api="/api/bot/guild/purposes/food"' in food
    assert 'data-bot-done="/bot/channels?saved=food#p-food"' in food
    assert ">Create # food<" in food
    assert '<input type="hidden" name="purposes" value="food" data-bot-list>' in food
    off = text.split('class="bot-offrow"', 1)[1].split("</li>", 1)[0]
    assert "Not on at this event" in off
    assert (
        "Photos (pictures for the screen) · Tournaments (match posts) · Match voice (a category)"
        " · Finals (the mini tourney's news)" in off
    )
    assert 'href="/bot/commands">turn on the photo wall, Tournaments or Finals</a>' in off
    roles = text.split(">Roles</h2>", 1)[1]
    assert '<option value="">Pick a role…</option>' in row(roles, "crew_role")
    assert ">Create @Crew<" in row(roles, "crew_role") and "Attendees" in roles
    assert "Event admins" not in text  # role-to-rights copy waits for #763


async def test_a_saved_pick_says_so_by_its_row(env: Env) -> None:
    guild = await server(env)
    news = env.discord.add_channel(guild.id, "announcements")
    assert (await put(env, "announcements", news)).status_code == 200
    text = html.unescape((await page(env, "/channels?saved=announcements")).text)
    assert "✓ Saved" in row(text, "announcements") and text.count("✓ Saved") == 1
    assert "✓ Saved" not in html.unescape((await page(env, "/channels?saved=<b>")).text)


async def test_all_bound_says_picking_saves_at_once(env: Env) -> None:
    guild = await server(env)
    for purpose in ("announcements", "now_and_next", "crew", "alerts"):
        assert (await put(env, purpose, env.discord.add_channel(guild.id, purpose))).is_success
    for purpose in ("crew_role", "attendee_role", "alert_role"):
        assert (await put(env, purpose, env.discord.add_role(guild.id, purpose))).is_success
    text = html.unescape((await page(env, "/channels")).text)
    assert "<b>All 7 set</b> · picking another saves at once" in text
    assert "Create the" not in text and ">Create #" not in text


async def test_no_create_the_bot_cannot_use(env: Env) -> None:
    """#893 item 1: without Manage channels or Manage roles the row says what to give the bot,
    in the check's words, instead of a Create that would make nothing."""
    await server(env, permissions=EVERYDAY)
    text = html.unescape((await page(env, "/channels")).text)
    assert "Create the" not in text and "bot-create" not in text
    give = "Give the bot's role “{}” in Server settings → Roles to create it."
    assert give.format("Manage channels") in row(text, "announcements")
    assert give.format("Manage roles") in row(text, "crew_role")
    # The summary does not offer what the bot cannot do.
    assert "<b>7 missing</b> · 0 set · pick one" in text and "let the bot make" not in text


async def test_create_is_offered_for_what_the_bot_can_make(env: Env) -> None:
    await server(env, permissions=MANAGER & ~MANAGE_ROLES)
    text = html.unescape((await page(env, "/channels")).text)
    assert ">Create the 4 missing<" in text
    assert ">Create # announcements<" in row(text, "announcements")
    crew_role = row(text, "crew_role")
    assert "bot-create" not in crew_role and "“Manage roles”" in crew_role


async def test_the_create_notice_says_what_was_made_and_what_is_left(env: Env) -> None:
    guild = await server(env)
    async with env.client() as c:
        made = await c.post("/api/bot/guild/purposes/create-missing", headers=env.admin())
    names = ",".join(made.json()["created"])
    text = html.unescape((await page(env, f"/channels?done=made&made={names}")).text)
    assert "Created 4 channels and 3 roles. Everything is set." in text
    news = next(i for i, c in guild.channels.items() if c["name"] == "announcements")
    del guild.channels[news]
    text = html.unescape((await page(env, "/channels?done=made&made=crew,nope")).text)
    assert "Created 1 channel. Still missing: Announcements. The check says why." in text


async def test_a_reader_sees_channels_without_the_pick_lists(env: Env) -> None:
    await server(env)
    r = await page(env, "/channels", env.reader())
    assert r.status_code == 200 and "data-bot-api" not in r.text


async def test_setup_shows_the_step_bar_instead_of_the_tabs(env: Env) -> None:
    await server(env)
    r = await page(env, "/channels?setup=1")
    assert "3 Channels and roles" in r.text and 'class="lanstage-tabs"' not in r.text
    assert 'href="/bot/check?setup=1"' in r.text


async def test_check_names_each_gap_with_its_whole_fix(env: Env) -> None:
    guild = await server(env, permissions=MANAGER & ~PIN_MESSAGES)
    env.contexts["ev-a"]["flags"] = {"pizza.enabled": True}
    food = env.discord.add_channel(guild.id, "food")
    assert (await put(env, "food", food)).status_code == 200
    r = await page(env, "/check")
    assert r.status_code == 200
    assert page_problems(r.text) == []
    assert "things to fix" in r.text and "checked 10:00" in r.text
    row = r.text.split('data-feature="food"', 1)[1].split("</li>", 1)[0]
    assert "Pin messages" in row and "Server settings → Roles" in row
    assert 'data-feature="tournaments"' in r.text and "Not on at this event" in r.text
    assert 'data-bot-api="/api/bot/guild/check"' in r.text  # Check again


async def test_a_gap_the_bot_fixes_itself_has_fix_it(env: Env) -> None:
    guild = await server(env)
    env.contexts["ev-a"]["flags"] = {"pizza.enabled": True}
    no_pin = [
        {"id": guild.bot_roles[SHARED_ID][0], "type": 0, "allow": "0", "deny": str(PIN_MESSAGES)}
    ]
    food = env.discord.add_channel(guild.id, "food", overwrites=no_pin)
    assert (await put(env, "food", food)).status_code == 200
    r = await page(env, "/check")
    row = r.text.split('data-feature="food"', 1)[1].split("</li>", 1)[0]
    assert 'data-bot-api="/api/bot/guild/check/fix"' in row and 'value="food"' in row


async def test_commands_lists_what_is_always_on_and_why(env: Env) -> None:
    env.deps.commands = COMMANDS
    await server(env, permissions=EVERYDAY)
    env.contexts["ev-a"]["flags"] = {"pizza.enabled": True, "screen.photos": False}
    headers = env.rights.sign_in(
        "u_org", "admin.rights.write", "bot.connection.read", "tenants.flags.write"
    )
    r = await page(env, "/commands", headers)
    assert r.status_code == 200
    assert page_problems(r.text) == []
    always = r.text.split("Always on", 1)[1].split("</li>", 1)[0]
    for name in ("/now", "/hub", "/privacy", "/announce", "/ticker"):
        assert name in always
    assert "no feature switch" in always
    food = r.text.split('data-flag="pizza.enabled"', 1)[1].split("</li>", 1)[0]
    assert "/food" in food and " checked" in food
    photos = r.text.split('data-flag="screen.photos"', 1)[1].split("</li>", 1)[0]
    assert "Send to the screen" in photos and " checked" not in photos
    assert 'data-bot-api="/api/tenants/current/flags"' in r.text
    assert 'data-bot-api="/api/bot/guild/commands/sync"' in r.text


async def test_without_the_flags_right_the_switch_is_a_word(env: Env) -> None:
    env.deps.commands = COMMANDS
    await server(env, permissions=EVERYDAY)
    env.contexts["ev-a"]["flags"] = {"pizza.enabled": True}
    r = await page(env, "/commands")
    assert "/api/tenants/current/flags" not in r.text
    food = r.text.split('data-flag="pizza.enabled"', 1)[1].split("</li>", 1)[0]
    assert ">On<" in food


async def test_discord_down_shows_in_the_tab_not_as_an_error_page(env: Env) -> None:
    guild = await server(env)
    env.discord.fail_next(502, path=f"/guilds/{guild.id}/channels")
    r = await page(env, "/channels")
    assert r.status_code == 200 and "Discord did not answer" in r.text


async def test_finals_row_says_where_its_switch_is(env: Env) -> None:
    env.deps.commands = COMMANDS
    env.deps.settings = FakeSettings({"finals_command": True})  # on, but nothing connected yet
    await server(env, permissions=EVERYDAY)
    env.contexts["ev-a"]["flags"] = {"finals.enabled": True}
    headers = env.rights.sign_in("u_org", "bot.connection.read", "tenants.flags.write")
    text = html.unescape((await page(env, "/commands", headers)).text)
    finals = text.split('data-flag="finals.enabled"', 1)[1].split("</li>", 1)[0]
    assert "/finals" in finals and "Switched on the Finals tab" in finals
    assert ">Off<" in finals and "data-bot-flag" not in finals  # no switch of the whole flag
    await env.sql(
        "ev-a",
        "INSERT INTO bot_finals_connections (address, tested_at)"
        " VALUES ('https://finals.example.org', now())",
    )
    text = html.unescape((await page(env, "/commands", headers)).text)
    finals = text.split('data-flag="finals.enabled"', 1)[1].split("</li>", 1)[0]
    assert ">On<" in finals
    env.deps.settings.values["finals_command"] = False
    text = html.unescape((await page(env, "/commands", headers)).text)
    finals = text.split('data-flag="finals.enabled"', 1)[1].split("</li>", 1)[0]
    assert ">Off<" in finals
