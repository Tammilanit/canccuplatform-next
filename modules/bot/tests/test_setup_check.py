"""The check (contracts/bot.md, The setup check): per feature what the bot needs in the event's
guild (a channel for each purpose, permissions in it, the privileged intents, the role order),
whether it has it, and a whole sentence to fix it; the fixes the bot can make itself it makes."""

from __future__ import annotations

from typing import Any

import pytest
from conftest import SHARED_ID, Env
from fakes import FakeSettings
from lanstage_kit.testing.discord import Intents
from test_purposes import EVERYDAY, MANAGER, create, put, server

from lanstage_bot.perms import (
    ADD_REACTIONS,
    MANAGE_CHANNELS,
    PIN_MESSAGES,
    SEND_MESSAGES,
    VIEW_CHANNEL,
)

ON = {"bot.presence": True, "bot.members": True, "pizza.enabled": True}


async def run(env: Env, method: str = "POST") -> dict[str, Any]:
    async with env.client() as c:
        r = await c.request(method, "/api/bot/guild/check", headers=env.reader())
    assert r.status_code == 200, r.text
    body: dict[str, Any] = r.json()
    return body


def feature(body: dict[str, Any], name: str) -> dict[str, Any]:
    found: list[dict[str, Any]] = [f for f in body["features"] if f["feature"] == name]
    return found[0]


async def test_a_server_set_up_by_create_missing_checks_clean(env: Env) -> None:
    await server(env)
    env.contexts["ev-a"]["flags"] = ON
    await create(env)
    body = await run(env)
    assert body["gaps"] == 0
    assert body["checked_at"] == "2026-11-27T10:00:00Z"
    assert {f["feature"]: f["state"] for f in body["features"]} == {
        "announcements": "ok",
        "now_and_next": "ok",
        "food": "ok",
        "photos": "not_on",
        "crew": "ok",
        "alerts": "ok",
        "tournaments": "not_on",
        "finals": "not_on",
        "presence": "ok",
        "roles": "ok",
    }
    [row] = feature(body, "food")["rows"]
    assert (row["need"], row["where"]["type"], row["where"]["name"], row["ok"]) == (
        "permission",
        "channel",
        "food",
        True,
    )
    assert {r["need"] for r in feature(body, "roles")["rows"]} == {"intent", "role_order"}
    assert feature(body, "photos")["rows"] == []


async def test_a_permission_the_channel_takes_away_is_fixed_by_the_bot(env: Env) -> None:
    guild = await server(env)
    env.contexts["ev-a"]["flags"] = ON
    bot_role = guild.bot_roles[SHARED_ID][0]
    no_pin = [{"id": bot_role, "type": 0, "allow": "0", "deny": str(PIN_MESSAGES)}]
    food = env.discord.add_channel(guild.id, "food", overwrites=no_pin)
    await put(env, "food", food)
    [row] = feature(await run(env), "food")["rows"]
    assert (row["ok"], row["missing"], row["fix_action"]) == (
        False,
        ["Pin messages"],
        "allow_in_channel",
    )
    assert row["fix"] == "Give the bot “Pin messages” in #food."
    async with env.client() as c:
        r = await c.post("/api/bot/guild/check/fix", json={"feature": "food"}, headers=env.admin())
    assert r.status_code == 200
    assert feature(r.json(), "food")["state"] == "ok"
    bot_user = env.discord.applications[SHARED_ID].bot_user_id
    mine = [o for o in guild.channels[food]["permission_overwrites"] if o["id"] == bot_user]
    assert int(mine[0]["allow"]) & PIN_MESSAGES
    assert env.audit.entries[-1]["action"] == "bot.check.fixed"


async def test_a_permission_the_bots_role_lacks_is_a_fix_in_words_only(env: Env) -> None:
    guild = await server(env, MANAGER & ~PIN_MESSAGES)
    env.contexts["ev-a"]["flags"] = ON
    await put(env, "food", env.discord.add_channel(guild.id, "food"))
    [row] = feature(await run(env), "food")["rows"]
    assert row["fix_action"] is None
    assert row["fix"] == "Give the bot's role “Pin messages” in Server settings → Roles."


async def test_a_missing_channel_points_to_create_missing(env: Env) -> None:
    await server(env)
    [row] = feature(await run(env), "announcements")["rows"]
    assert (row["need"], row["ok"], row["fix_action"]) == ("purpose", False, "create_missing")
    assert "Create what is missing" in row["fix"]


async def test_without_manage_channels_create_missing_is_not_offered(env: Env) -> None:
    await server(env, EVERYDAY)
    [row] = feature(await run(env), "announcements")["rows"]
    assert row["fix_action"] is None
    assert "Manage channels" in row["fix"]


async def test_an_intent_the_application_lacks_is_named(env: Env) -> None:
    await server(env)
    env.contexts["ev-a"]["flags"] = ON
    env.discord.applications[SHARED_ID].privileged = Intents.NONE
    body = await run(env)
    [row] = feature(body, "presence")["rows"]
    assert (row["need"], row["ok"], row["where"]["name"]) == ("intent", False, "Presence intent")
    assert "platform" in row["fix"]  # the shared bot: its operator turns it on


async def test_the_photo_wall_needs_add_reactions_and_the_message_content_intent(
    env: Env,
) -> None:
    """#912: a crew reaction in #photos reads the picture with the Message Content intent and
    marks it ✅; without the intent the Apps menu still works, and the row says so."""
    await server(env, MANAGER | ADD_REACTIONS)
    env.contexts["ev-a"]["flags"] = {"screen.photos": True}
    await create(env)
    rows = feature(await run(env), "photos")["rows"]
    assert {(r["need"], r["ok"]) for r in rows} == {("permission", True), ("intent", True)}
    env.discord.applications[SHARED_ID].privileged = Intents.GUILD_MEMBERS
    [intent] = [r for r in feature(await run(env), "photos")["rows"] if r["need"] == "intent"]
    assert (intent["ok"], intent["where"]["name"]) == (False, "Message Content intent")
    assert intent["fix"] == (
        "The platform's bot has no Message Content intent. Ask the platform's operator to turn"
        " it on. Until then a crew reaction in #photos puts nothing on the screen; “Send to the"
        " screen” in a message's Apps menu still does."
    )


async def test_tournaments_is_open_to_players_and_its_posts_need_the_message_content_intent(
    env: Env,
) -> None:
    """#951: players post their clips in #tournaments, which the bot reads back by REST for the
    attachments; without the intent the hub still takes them, and the row says so."""
    await server(env)
    env.contexts["ev-a"]["flags"] = {"tournament.enabled": True}
    await create(env)
    made = {
        c["name"]: c for c in env.discord.guilds[next(iter(env.discord.guilds))].channels.values()
    }
    everyone = [o for o in made["tournaments"]["permission_overwrites"] if o["type"] == 0]
    assert not any(int(o["deny"]) & SEND_MESSAGES for o in everyone)
    rows = feature(await run(env), "tournaments")["rows"]
    [posts] = [r for r in rows if r["where"]["name"] == "tournaments"]
    assert posts["ok"]
    env.discord.applications[SHARED_ID].privileged = Intents.GUILD_MEMBERS
    [intent] = [r for r in feature(await run(env), "tournaments")["rows"] if r["need"] == "intent"]
    assert (intent["ok"], intent["where"]["name"]) == (False, "Message Content intent")
    assert intent["fix"].endswith(
        " Until then a clip or a photo posted in #tournaments does not reach the crew's queue;"
        " Share a moment on the hub still does."
    )


async def test_without_add_reactions_in_photos_the_check_names_it(env: Env) -> None:
    """The bot marks a picture on the wall with its own ✅ (#912)."""
    await server(env)
    env.contexts["ev-a"]["flags"] = {"screen.photos": True}
    await create(env)
    [row] = [r for r in feature(await run(env), "photos")["rows"] if r["need"] == "permission"]
    assert (row["ok"], row["missing"]) == (False, ["Add reactions"])
    assert row["fix"] == "Give the bot's role “Add reactions” in Server settings → Roles."


async def test_a_bound_role_above_the_bots_role_is_a_role_order_gap(env: Env) -> None:
    guild = await server(env)
    env.contexts["ev-a"]["flags"] = ON
    above = env.discord.add_role(guild.id, "Attendee")
    await put(env, "attendee_role", above)
    rows = feature(await run(env), "roles")["rows"]
    [gap] = [r for r in rows if r["need"] == "role_order"]
    assert (gap["ok"], gap["where"]["name"]) == (False, "Attendee")
    assert gap["fix"] == "Move the bot's role above Attendee in Server settings → Roles."


async def test_create_missing_is_offered_only_where_it_would_make_something(env: Env) -> None:
    """While a picked role sits above the bot's, no role is made, and the crew channel waits for
    the crew role: their rows offer no Create that would do nothing (#888)."""
    guild = await server(env)
    env.contexts["ev-a"]["flags"] = ON
    above = env.discord.add_role(guild.id, "Attendee")
    await put(env, "attendee_role", above)
    body = await run(env)
    [crew_role] = [r for r in feature(body, "roles")["rows"] if r["need"] == "purpose"]
    [crew] = feature(body, "crew")["rows"]
    for row in (crew_role, crew):
        assert row["fix_action"] is None
        assert "move the bot's role above" in row["fix"]
    [news] = feature(body, "announcements")["rows"]
    assert news["fix_action"] == "create_missing"


async def test_the_last_check_is_shown_until_it_runs_again(env: Env) -> None:
    guild = await server(env)
    channel = env.discord.add_channel(guild.id, "news")
    await put(env, "announcements", channel)
    first = await run(env, "GET")
    assert feature(first, "announcements")["state"] == "ok"
    del guild.channels[channel]
    assert await run(env, "GET") == first
    assert feature(await run(env), "announcements")["state"] == "gaps"


async def test_fixing_needs_the_event_admin_role_and_a_known_feature(env: Env) -> None:
    await server(env)
    async with env.client() as c:
        r = await c.post("/api/bot/guild/check/fix", json={"feature": "food"}, headers=env.reader())
        assert r.status_code == 403
        r = await c.post("/api/bot/guild/check/fix", json={"feature": "x"}, headers=env.admin())
        assert (r.status_code, r.json()["error"]["code"]) == (400, "invalid_request")


async def test_a_channel_the_bot_cannot_view_is_a_fix_in_words_and_a_refused_fix_is_502(
    env: Env,
) -> None:
    guild = await server(env)
    env.contexts["ev-a"]["flags"] = ON
    hidden = [{"id": guild.id, "type": 0, "allow": "0", "deny": str(VIEW_CHANNEL)}]
    crew = env.discord.add_channel(guild.id, "crew", overwrites=hidden)
    await put(env, "food", crew)
    [row] = feature(await run(env), "food")["rows"]
    assert row["ok"] is False
    assert row["fix_action"] is None
    async with env.client() as c:
        r = await c.post("/api/bot/guild/check/fix", json={"feature": "food"}, headers=env.admin())
    assert r.status_code == 200  # nothing was offered, so nothing was tried
    assert "bot.check.fixed" not in [e["action"] for e in env.audit.entries]


async def test_a_refused_overwrite_is_502_and_not_audited(env: Env) -> None:
    guild = await server(env)
    env.contexts["ev-a"]["flags"] = ON
    bot_role = guild.bot_roles[SHARED_ID][0]
    no_pin = [{"id": bot_role, "type": 0, "allow": "0", "deny": str(PIN_MESSAGES)}]
    await put(env, "food", env.discord.add_channel(guild.id, "food", overwrites=no_pin))
    env.discord.fail_next(403, method="PUT")
    async with env.client() as c:
        r = await c.post("/api/bot/guild/check/fix", json={"feature": "food"}, headers=env.admin())
    assert r.status_code == 502
    assert "bot.check.fixed" not in [e["action"] for e in env.audit.entries]


async def test_the_check_is_503_when_the_bots_member_or_application_cannot_be_read(
    env: Env,
) -> None:
    guild = await server(env)
    env.contexts["ev-a"]["flags"] = ON
    bot_user = env.discord.applications[SHARED_ID].bot_user_id
    for path in (f"/guilds/{guild.id}/members/{bot_user}", "/applications/@me"):
        env.discord.fail_next(429, path=path)
        async with env.client() as c:
            r = await c.post("/api/bot/guild/check", headers=env.reader())
        assert r.status_code == 503, path
        assert await env.keys.get(f"bot:check:ev-a:{guild.id}") is None


@pytest.mark.parametrize("change", ["unbind", "purpose", "create_missing", "finals_switch"])
async def test_a_change_to_the_setup_drops_the_kept_check(env: Env, change: str) -> None:
    """A rebind of the same server, a new pick or what create-missing made never shows the
    check of the setup before it."""
    guild = await server(env)
    env.contexts["ev-a"]["flags"] = ON
    await run(env)
    kept = f"bot:check:ev-a:{guild.id}"
    assert await env.keys.get(kept) is not None
    if change == "unbind":
        async with env.client() as c:
            r = await c.delete("/api/bot/guild", headers=env.admin())
        assert r.status_code == 204
    elif change == "finals_switch":
        env.deps.settings = FakeSettings()
        lead = env.rights.sign_in("u_lead", "bot.settings.write")
        async with env.client() as c:
            r = await c.put("/api/bot/finals/discord", json={"command": True}, headers=lead)
        assert r.status_code == 200
    elif change == "purpose":
        news = env.discord.add_channel(guild.id, "news")
        assert (await put(env, "announcements", news)).status_code == 200
    else:
        assert (await create(env)).status_code == 200
    assert await env.keys.get(kept) is None


async def test_finals_needs_its_channel_only_while_the_finals_switch_is_on(env: Env) -> None:
    """`finals.enabled` is on by default at every event, but the channel carries only the posts
    the `/finals` switch turns on: an event without it checks clean and gets no #finals, and no
    Finals voice category either (#1731)."""
    await server(env)
    env.contexts["ev-a"]["flags"] = {**ON, "finals.enabled": True}
    env.deps.settings = FakeSettings()
    made = await create(env)
    assert not {"finals", "finals_voice"} & set(made.json()["created"])
    states = {p["purpose"]: p["state"] for p in made.json()["purposes"]}
    assert (states["finals"], states["finals_voice"]) == ("not_on", "not_on")
    body = await run(env)
    assert (body["gaps"], feature(body, "finals")["state"]) == (0, "not_on")
    env.deps.settings.values["finals_command"] = True
    channel, category = feature(await run(env), "finals")["rows"]
    assert (channel["need"], channel["ok"], category["ok"]) == ("purpose", False, False)
    assert channel["fix"].startswith("Finals has no channel: pick one on Channels")
    assert category["fix"].startswith("Finals voice has no category: pick one on Channels")
    assert (await create(env)).json()["created"] == ["finals", "finals_voice"]
    assert feature(await run(env), "finals")["state"] == "ok"
    # A category of the crew's own where the bot cannot make channels: the check says what to
    # fix there, nothing else.
    guild = env.discord.guilds[next(iter(env.discord.guilds))]
    role = next(r for r in guild.roles.values() if r["name"] == "Platform Bot")
    role["permissions"] = str(MANAGER & ~MANAGE_CHANNELS)
    theirs = env.discord.add_channel(guild.id, "Finals voice", type=4)
    assert (await put(env, "finals_voice", theirs)).status_code == 200
    gaps = [r for r in feature(await run(env), "finals")["rows"] if not r["ok"]]
    assert [(r["need"], r["where"]["name"], r["missing"]) for r in gaps] == [
        ("permission", "Finals voice", ["Manage channels"])
    ]
    assert gaps[0]["fix"] == "Give the bot's role “Manage channels” in Server settings → Roles."


async def test_the_intent_rows_name_the_channel_the_feature_is_bound_to(env: Env) -> None:
    """#1258: Tournaments bound to another channel than one named #tournaments: the intent row
    names that channel, so the check does not look misconfigured."""
    await server(env, MANAGER | ADD_REACTIONS)
    env.contexts["ev-a"]["flags"] = {"tournament.enabled": True, "screen.photos": True}
    await create(env)
    guild = env.discord.guilds[next(iter(env.discord.guilds))]
    for c in guild.channels.values():
        if c["name"] in ("tournaments", "photos"):
            c["name"] = f"event-{c['name']}"
    env.discord.applications[SHARED_ID].privileged = Intents.GUILD_MEMBERS
    body = await run(env)
    fixes = {
        name: next(r["fix"] for r in feature(body, name)["rows"] if r["need"] == "intent")
        for name in ("tournaments", "photos")
    }
    assert "posted in #event-tournaments does not" in fixes["tournaments"]
    assert "a crew reaction in #event-photos puts" in fixes["photos"]
    assert "#tournaments" not in fixes["tournaments"] and "#photos " not in fixes["photos"]
