"""Reactions in #photos through the router (#912), and a moderator clearing a message's
reactions (#928): to the photos handler as their own task, one message's in the order they came,
only while the photo wall's flag is on."""

from __future__ import annotations

import asyncio
from typing import Any

from conftest import Env
from test_router import GUILD, Recorder, bind, router


async def test_a_reaction_reaches_the_photos_handler_only_with_the_photo_wall_on(env: Env) -> None:
    """#912: reactions go to the photos handler as their own task, and only for a bound guild
    whose event has `screen.photos` on."""
    await bind(env)
    seen = Recorder()
    r, _ = router(env, handlers={"photos": seen})
    reaction = {"guild_id": GUILD, "channel_id": "c", "message_id": "m", "user_id": "1"}
    env.contexts["ev-a"]["flags"] = {}
    await r.dispatch("MESSAGE_REACTION_ADD", reaction)
    await r.dispatch("MESSAGE_REACTION_ADD", {**reaction, "guild_id": "100000000000000502"})
    await r.idle()
    assert seen.seen == []
    env.contexts["ev-a"]["flags"] = {"screen.photos": True}
    r, _ = router(env, handlers={"photos": seen})
    await r.dispatch("MESSAGE_REACTION_ADD", reaction)
    await r.dispatch("MESSAGE_REACTION_REMOVE", reaction)
    await r.idle()
    assert [(t, e) for t, e, _ in seen.seen] == [
        ("ev-a", "MESSAGE_REACTION_ADD"),
        ("ev-a", "MESSAGE_REACTION_REMOVE"),
    ]


async def test_one_messages_reactions_reach_the_handler_in_the_order_they_came(env: Env) -> None:
    """A reaction taken away at once must not overtake its own add, or the picture would stay
    on the wall with no reaction left; another message's reactions do not wait."""
    await bind(env)
    env.contexts["ev-a"]["flags"] = {"screen.photos": True}
    gate, other, order = asyncio.Event(), asyncio.Event(), []

    async def slow(event: str, data: dict[str, Any]) -> None:
        if (event, data["message_id"]) == ("MESSAGE_REACTION_ADD", "m"):
            await gate.wait()
        order.append((event, data["message_id"]))
        if data["message_id"] == "other":
            other.set()

    r, _ = router(env, handlers={"photos": slow})
    reaction = {"guild_id": GUILD, "channel_id": "c", "message_id": "m", "user_id": "1"}
    await r.dispatch("MESSAGE_REACTION_ADD", reaction)
    await r.dispatch("MESSAGE_REACTION_REMOVE", reaction)
    await r.dispatch("MESSAGE_REACTION_ADD", {**reaction, "message_id": "other"})
    # The other message's reaction is done while "m" still waits: no fixed sleep, which a busy
    # host's slower route lookup outran.
    await asyncio.wait_for(other.wait(), 2)
    assert order == [("MESSAGE_REACTION_ADD", "other")]
    gate.set()
    await r.idle()
    assert order[1:] == [("MESSAGE_REACTION_ADD", "m"), ("MESSAGE_REACTION_REMOVE", "m")]


async def test_a_cleared_messages_reactions_reach_the_photos_handler_in_order(env: Env) -> None:
    """#928: a moderator clearing all of a message's reactions, or one emoji's, goes to the
    photos handler like a removal, after the reactions before it."""
    await bind(env)
    env.contexts["ev-a"]["flags"] = {"screen.photos": True}
    gate, other, order = asyncio.Event(), asyncio.Event(), []

    async def slow(event: str, data: dict[str, Any]) -> None:
        if data["message_id"] == "other":
            order.append("other")
            other.set()
            return
        if event == "MESSAGE_REACTION_ADD":
            await gate.wait()
        order.append(event)

    r, _ = router(env, handlers={"photos": slow})
    cleared = {"guild_id": GUILD, "channel_id": "c", "message_id": "m"}
    await r.dispatch("MESSAGE_REACTION_ADD", {**cleared, "user_id": "1"})
    await r.dispatch("MESSAGE_REACTION_REMOVE_EMOJI", {**cleared, "emoji": {"name": "🔥"}})
    await r.dispatch("MESSAGE_REACTION_REMOVE_ALL", cleared)
    await r.dispatch("MESSAGE_REACTION_ADD", {**cleared, "message_id": "other", "user_id": "1"})
    # Handed over after the clears, another message's reaction is done while they still wait:
    # no fixed sleep, which a busy host outruns.
    await asyncio.wait_for(other.wait(), 2)
    assert order == ["other"]
    gate.set()
    await r.idle()
    assert order[1:] == [
        "MESSAGE_REACTION_ADD",
        "MESSAGE_REACTION_REMOVE_EMOJI",
        "MESSAGE_REACTION_REMOVE_ALL",
    ]
