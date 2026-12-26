"""The Discord bot switched off for an event (#745; contracts/bot.md, Feature flags): its commands
go from the server, every handler refuses, it posts nothing, its pages say it is not at this event,
and on again (or never saved) everything is as it was."""

from __future__ import annotations

import time
from dataclasses import replace

from conftest import SHARED_ID, Env
from test_guild import bound
from test_pages import page
from test_posts import SENT, Server, server
from test_presence_paths import get, serving
from test_router import GUILD, Recorder, bind, router
from trial import FLAG, TRIAL

from lanstage_bot import commands, speech
from lanstage_bot.texts import text

__all__ = ["server"]  # the fixture, shared with test_posts
OFF = {"bot.enabled": False}


async def test_its_commands_go_while_off_and_come_back_on(env: Env) -> None:
    guild = await bound(env)
    d = replace(env.deps, commands=(TRIAL,))
    env.contexts["ev-a"]["flags"] = {FLAG: True} | OFF
    await commands.register(d, env.contexts["ev-a"])
    assert guild.commands[SHARED_ID] == []
    [row] = await env.fetch("ev-a", "SELECT commands_status FROM bot_bindings")
    assert row["commands_status"] == "removed"
    env.contexts["ev-a"]["flags"] = {FLAG: True, "bot.enabled": True}
    await commands.register(d, env.contexts["ev-a"])
    assert [c["name"] for c in guild.commands[SHARED_ID]] == ["trial"]


async def test_a_flag_never_saved_leaves_the_commands_as_they_were(env: Env) -> None:
    guild = await bound(env)
    env.contexts["ev-a"]["flags"] = {FLAG: True}
    await commands.register(replace(env.deps, commands=(TRIAL,)), env.contexts["ev-a"])
    assert [c["name"] for c in guild.commands[SHARED_ID]] == ["trial"]


async def test_an_interaction_while_off_is_answered_privately_and_handled_by_none(
    env: Env,
) -> None:
    await bind(env)
    env.contexts["ev-a"]["flags"] = OFF
    handler = Recorder()
    r, _ = router(env, handlers={"interaction": handler})
    data = {"id": "100000000000000804", "token": "t", "guild_id": GUILD, "locale": "en-GB"}
    await r.dispatch("INTERACTION_CREATE", data)
    await r.idle()
    assert handler.seen == []
    assert env.discord.interaction_answers[-1][1]["data"]["content"] == text("answer.bot_off", "en")
    env.deps.event_settings.values["language"] = "fi"  # #1607: the event's, as kept
    await r.dispatch("INTERACTION_CREATE", {**data, "id": "100000000000000805"})
    await r.idle()
    said = env.discord.interaction_answers[-1][1]["data"]["content"]
    assert said.startswith("Botti on kytketty pois tästä tapahtumasta. Kysy tiimiltä;")


async def test_the_answer_while_off_follows_the_persons_kept_choice(env: Env) -> None:
    # The router's early answers read only what is kept (contracts/bot.md): the person's kept
    # choice first, then the event's (#1607).
    await bind(env)
    env.contexts["ev-a"]["flags"] = OFF
    r, _ = router(env, handlers={})
    speech.forget()
    speech._own[("ev-a", "42")] = (time.monotonic() + 60, "fi")
    data = {"id": "100000000000000806", "token": "t", "guild_id": GUILD, "locale": "en-GB"}
    try:
        await r.dispatch("INTERACTION_CREATE", {**data, "member": {"user": {"id": "42"}}})
        await r.idle()
        said = env.discord.interaction_answers[-1][1]["data"]["content"]
        assert said.startswith("Botti on kytketty pois tästä tapahtumasta.")
        await r.dispatch("INTERACTION_CREATE", {**data, "id": "100000000000000807"})
        await r.idle()
        assert env.discord.interaction_answers[-1][1]["data"]["content"] == text(
            "answer.bot_off", "en"
        )
    finally:
        speech.forget()


async def test_no_feed_reaches_a_handler_while_off(env: Env) -> None:
    await bind(env)
    env.contexts["ev-a"]["flags"] = {"bot.presence": True} | OFF
    feed = Recorder()
    r, _ = router(env, handlers={"bot.presence": feed})
    await r.dispatch("PRESENCE_UPDATE", {"guild_id": GUILD, "user": {"id": "1"}})
    assert feed.seen == []


async def test_no_announcement_is_posted_while_off(server: Server) -> None:
    server.env.contexts["ev-a"]["flags"] = OFF
    await server.deliver("sent", SENT)
    assert server.messages == []
    server.env.contexts["ev-a"]["flags"] = {}
    await server.deliver("sent", SENT)
    assert len(server.messages) == 1


async def test_its_pages_say_it_is_not_at_this_event(env: Env) -> None:
    env.contexts["ev-a"]["flags"] = OFF
    for path in ("/", "/channels", "/commands", "/check", "/setup"):
        r = await page(env, path)
        assert r.status_code == 404, path
        assert "The Discord bot is not at this event" in r.text
    async with env.client() as c:
        assert (await c.get("/static/bot.css")).status_code == 200
        # The binding and its settings stay: the API still reads them.
        assert (await c.get("/api/bot/connection", headers=env.admin())).status_code == 200
    env.contexts["ev-a"]["flags"] = {}
    assert (await page(env, "/")).status_code == 200


async def test_who_plays_what_is_not_available_while_off(env: Env) -> None:
    await serving(env)
    assert (await get(env, "playing")).json()["available"] is True
    env.contexts["ev-a"]["flags"]["bot.enabled"] = False
    body = (await get(env, "playing")).json()
    assert body["available"] is False and body["as_of"] is None
