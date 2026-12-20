"""A test on the real server in private (#1038): the posts can go to a private text channel and the
match rooms are made in a private category, where they keep its privacy; no template the bot
makes from ever opens anything to @everyone."""

from __future__ import annotations

from typing import Any

from conftest import SHARED_ID, Env
from match_world import match_world
from test_flags_declared import declared
from test_purposes import create, put, server
from test_setup_check import feature, run

from lanstage_bot.perms import VIEW_CHANNEL

CONNECT = 1 << 20
OFF = str(VIEW_CHANNEL | CONNECT)


def private(everyone: str, bot_user: str, role: str | None = None) -> list[dict[str, Any]]:
    """Hidden from @everyone, seen by the bot (a member's overwrite) and the test role."""
    out = [{"id": everyone, "type": 0, "allow": "0", "deny": OFF}]
    if role is not None:
        out.append({"id": role, "type": 0, "allow": OFF, "deny": "0"})
    return [*out, {"id": bot_user, "type": 1, "allow": OFF, "deny": "0"}]


async def test_on_dev_a_lobby_is_made_inside_the_private_category_and_stays_private(
    env: Env,
) -> None:
    w = await match_world(env)
    env.deps.dev = True
    env.contexts["ev-a"]["flags"] = {k: v["default"] for k, v in declared().items()}
    tester = env.discord.add_role(w.guild.id, "lanstage test")
    bot_user = env.discord.applications[SHARED_ID].bot_user_id
    hidden = private(w.guild.id, bot_user, tester)
    w.guild.channels[w.category]["permission_overwrites"] = hidden
    w.guild.channels[w.tournaments]["permission_overwrites"] = hidden
    rooms = [{"room_key": "lobby", "name": "Test lobby", "team_id": None}]
    await w.send("rooms_requested", "rq_lobby", rooms=rooms)
    room = w.guild.channels[w.rooms()["Test lobby"]]
    assert room["parent_id"] == w.category
    assert room["permission_overwrites"] == hidden  # synced with the category
    [made] = [
        r for r in env.discord.requests if r.method == "POST" and r.path.endswith("/channels")
    ]
    assert "permission_overwrites" not in made.body  # none of its own to drift from it
    [line] = env.discord.messages[w.tournaments]
    assert f"<#{room['id']}>" in str(line)


async def test_a_private_text_channel_takes_the_posts(env: Env) -> None:
    guild = await server(env)
    bot_user = env.discord.applications[SHARED_ID].bot_user_id
    hidden = env.discord.add_channel(
        guild.id, "lanstage-test", overwrites=private(guild.id, bot_user)
    )
    r = await put(env, "announcements", hidden)
    assert r.status_code == 200 and r.json()["state"] == "bound"
    assert feature(await run(env), "announcements")["state"] == "ok"


async def test_no_template_opens_anything_to_everyone(env: Env) -> None:
    guild = await server(env)
    env.contexts["ev-a"]["flags"] = {k: True for k in declared()}
    assert (await create(env)).status_code == 200
    made = [c for c in guild.channels.values() if c["name"] != "general"]
    assert {c["name"] for c in made} >= {"tournaments", "Match voice", "crew", "food"}
    for channel in made:
        to_everyone = [o for o in channel["permission_overwrites"] if o["id"] == guild.id]
        assert all(o["allow"] == "0" for o in to_everyone), channel["name"]
