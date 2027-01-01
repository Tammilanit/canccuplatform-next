"""Voice for the match rooms (#129; contracts/bot.md, Match voice): with the tournament on, the
voice states reach the `match_voice` handler (which keeps only the bot's own match rooms) even
when the `bot.voice` feed is off, and never while the tournament is off; with Finals on too, for
its teams' rooms (#1731)."""

from __future__ import annotations

from conftest import Env
from test_router import GUILD, Recorder, bind, router


async def test_voice_reaches_the_match_rooms_only_with_the_tournament_or_finals_on(
    env: Env,
) -> None:
    await bind(env)
    feed, rooms = Recorder(), Recorder()
    handlers = {"bot.voice": feed, "guild": feed, "match_voice": rooms}
    r, _ = router(env, handlers=handlers)
    state = {"guild_id": GUILD, "user_id": "1", "channel_id": "v1"}
    snapshot = {"id": GUILD, "channels": [], "voice_states": [state]}
    env.contexts["ev-a"]["flags"] = {"tournament.enabled": True}
    await r.dispatch("VOICE_STATE_UPDATE", state)
    await r.dispatch("GUILD_CREATE", snapshot)
    env.contexts["ev-a"]["flags"] = {"finals.enabled": False}
    r, _ = router(env, handlers=handlers)  # a router reads the flags afresh
    await r.dispatch("VOICE_STATE_UPDATE", state)
    await r.dispatch("GUILD_CREATE", snapshot)
    env.contexts["ev-a"]["flags"] = {"finals.enabled": True}
    r, _ = router(env, handlers=handlers)
    await r.dispatch("VOICE_STATE_UPDATE", state)
    assert [(t, e, d) for t, e, d in rooms.seen] == [
        ("ev-a", "VOICE_STATE_UPDATE", state),
        ("ev-a", "GUILD_CREATE", {"id": GUILD, "voice_states": [state]}),
        ("ev-a", "VOICE_STATE_UPDATE", state),
    ]
    assert all(e == "GUILD_CREATE" and "voice_states" not in d for _, e, d in feed.seen)


async def test_messages_reach_the_footage_pickup_only_with_the_tournament_on(env: Env) -> None:
    """#951: a post in #tournaments may carry a clip, also with the `bot.messages` feed off."""
    await bind(env)
    feed, footage = Recorder(), Recorder()
    r, _ = router(env, handlers={"bot.messages": feed, "guild": feed, "footage": footage})
    message = {"guild_id": GUILD, "id": "5", "channel_id": "c1", "author": {"id": "1"}}
    env.contexts["ev-a"]["flags"] = {"tournament.enabled": True}
    await r.dispatch("MESSAGE_CREATE", message)
    env.contexts["ev-a"]["flags"] = {}
    r, _ = router(env, handlers={"bot.messages": feed, "guild": feed, "footage": footage})
    await r.dispatch("MESSAGE_CREATE", message)
    assert footage.seen == [("ev-a", "MESSAGE_CREATE", message)]
    assert feed.seen == []
