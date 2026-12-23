"""A Discord outage never counts (E14, #1493; contracts/bot.md, Counts): while the client is not
ready no minute is counted or published, so the screens never read an empty hall, and the counts
are trusted again only after two good minutes, so a reconnect is never a rush. Tested on the
feeds' own readiness and end to end with the fake Discord."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Callable
from datetime import timedelta
from typing import Any

import pytest
from conftest import API, SHARED_ID, Env
from fakes import connector
from lanstage_kit.testing import discord as fake_discord
from test_counts import GUILD, T0, at, feed, message, new_feeds, of, snapshot

from lanstage_bot.client import DiscordClient
from lanstage_bot.feeds import Feeds
from lanstage_bot.gateway import Connector, Transport
from lanstage_bot.rest import RestError
from lanstage_bot.router import FEEDS, INTENTS, Directory, Handler, Router

FLAGS = sorted(set(FEEDS.values()))


@pytest.fixture
async def counting(env: Env) -> Feeds:
    """test_counts' event on its guild, at T0."""
    env.contexts["ev-a"]["flags"] = dict.fromkeys(FLAGS, True)
    await env.platform_sql("INSERT INTO bot_guild_routes VALUES ($1, 'ev-a', $2)", GUILD, SHARED_ID)
    env.deps.now = lambda: T0
    env.keys.now_ms = int(T0.timestamp() * 1000)
    return new_feeds(env)


async def minutes(env: Env) -> list[tuple[object, object]]:
    rows = await env.fetch("ev-a", "SELECT minute, online FROM bot_counts_minute ORDER BY minute")
    return [(r["minute"], r["online"]) for r in rows]


async def test_nothing_is_counted_while_the_client_is_not_ready(env: Env, counting: Feeds) -> None:
    feeds = counting
    ready = True
    feeds.ready = lambda: ready
    await at(env, feeds, T0)
    await feed(feeds, "GUILD_CREATE", snapshot())
    await at(env, feeds, T0 + timedelta(minutes=1, seconds=1))
    assert await minutes(env) == [(T0, 2)]
    # The outage: the gateway's state stops following Discord, so its counts say nothing.
    ready = False
    await feed(feeds, "MESSAGE_CREATE", message("1"))
    for m in (2, 3):
        await at(env, feeds, T0 + timedelta(minutes=m, seconds=1))
    assert await minutes(env) == [(T0, 2)]
    assert len(of(env, "bot.presence.counted")) == 1
    assert len(of(env, "bot.voice.counted")) == 1
    assert len(of(env, "bot.activities.counted")) == 1


async def test_counts_come_back_after_two_good_minutes(env: Env, counting: Feeds) -> None:
    feeds = counting
    ready = False
    feeds.ready = lambda: ready
    await at(env, feeds, T0)
    await feed(feeds, "GUILD_CREATE", snapshot())
    await at(env, feeds, T0 + timedelta(minutes=1, seconds=1))  # 10:00, not ready
    ready = True
    await feed(feeds, "MESSAGE_CREATE", message("2"))
    await at(env, feeds, T0 + timedelta(minutes=2, seconds=1))  # 10:01, its first good minute
    assert await minutes(env) == []
    assert of(env, "bot.presence.counted") == []
    await at(env, feeds, T0 + timedelta(minutes=3, seconds=1))  # 10:02, the second
    # The minute before keeps its message, as a minute the bot missed does; no zero is written.
    rows = await env.fetch("ev-a", "SELECT minute, online, messages FROM bot_counts_minute")
    assert [(r["minute"], r["online"], r["messages"]) for r in rows] == [
        (T0 + timedelta(minutes=1), None, 1),
        (T0 + timedelta(minutes=2), 2, 0),
    ]
    [presence] = of(env, "bot.presence.counted")
    assert presence["online"] == 2


async def test_a_minute_with_a_short_drop_is_no_good_minute(env: Env, counting: Feeds) -> None:
    feeds = counting
    states = iter([True, False, True])
    ready = True
    feeds.ready = lambda: ready
    await at(env, feeds, T0)
    await feed(feeds, "GUILD_CREATE", snapshot())
    # The run loop looks every few seconds: a drop and a reconnect within one minute.
    for _ in range(3):
        ready = next(states)
        feeds.watch()
    await at(env, feeds, T0 + timedelta(minutes=1, seconds=1))
    await at(env, feeds, T0 + timedelta(minutes=2, seconds=1))
    assert await minutes(env) == []
    await at(env, feeds, T0 + timedelta(minutes=3, seconds=1))
    assert await minutes(env) == [(T0 + timedelta(minutes=2), 2)]


async def run_from(env: Env, feeds: Feeds, start: timedelta) -> None:
    """`feeds.run` from T0 + start, its 5 s looks on a test clock, until 10:03:10."""
    clock = T0 + start

    class Stop(Exception):
        pass

    def now() -> Any:
        return clock

    async def sleep(_: float) -> None:
        nonlocal clock
        clock += timedelta(seconds=5)
        env.keys.now_ms = int(clock.timestamp() * 1000)
        if clock > T0 + timedelta(minutes=3, seconds=10):
            raise Stop

    env.deps.now = now
    await feed(feeds, "GUILD_CREATE", snapshot())
    with pytest.raises(Stop):
        await feeds.run(sleep)


async def test_a_start_is_a_reconnect_its_minute_and_the_next_are_not_counted(
    env: Env, counting: Feeds
) -> None:
    # A container starts, or takes the lease, at 10:00:30.
    await run_from(env, counting, timedelta(seconds=30))
    # 09:59 it never watched, 10:00 only from its start, 10:01 the refill's: 10:02 is the first.
    assert await minutes(env) == [(T0 + timedelta(minutes=2), 2)]


async def test_a_start_in_a_minute_s_last_seconds_skips_only_that_minute_and_the_next(
    env: Env, counting: Feeds
) -> None:
    """#1541: its first look is in the next minute already, so its first tick counts the start's
    own minute; 10:01 is the refill's, and 10:02 is counted as after any other start."""
    await run_from(env, counting, timedelta(seconds=57))
    assert await minutes(env) == [(T0 + timedelta(minutes=2), 2)]


async def test_a_paused_client_with_its_gateway_ready_still_counts(
    env: Env, counting: Feeds
) -> None:
    """#1507: refused REST calls pause the client for 10 minutes, but the gateway, and so the
    live state, still follows Discord: its minutes are counted as before."""
    feeds = counting
    app = env.discord.applications[SHARED_ID]
    client = DiscordClient(
        SHARED_ID,
        app.token,
        http=env.discord.http_client(),
        api_url=API,
        connector=connector(env.discord),
        intents=INTENTS,
        on_status=lambda c: None,
        on_dispatch=lambda event, data: asyncio.sleep(0),
        rest_options={"breaker_threshold": 1},
    )
    feeds.ready = lambda: client.gateway_ready
    await client.start()
    try:
        await until(lambda: client.status["status"] == "ready", "ready")
        await at(env, feeds, T0)
        await feed(feeds, "GUILD_CREATE", snapshot())
        env.discord.fail_next(403)
        with pytest.raises(RestError):
            await client.rest.request("GET", "/users/@me", tenant="ev-a")
        assert client.status["status"] == "paused"
        for m in (1, 2, 3):
            await at(env, feeds, T0 + timedelta(minutes=m, seconds=1))
        assert await minutes(env) == [(T0 + timedelta(minutes=m), 2) for m in (0, 1, 2)]
        assert len(of(env, "bot.presence.counted")) == 3
    finally:
        await client.stop()


def failing(fake: fake_discord.FakeDiscord, down: Callable[[], bool]) -> Connector:
    """The fake's gateway, unreachable while `down` says so: Discord's outage."""
    inner = connector(fake)

    async def connect(url: str) -> Transport:
        if down():
            raise OSError("Discord is unreachable")
        return await inner(url)

    return connect


async def until(check: Callable[[], bool], what: str, seconds: float = 15) -> None:
    deadline = time.monotonic() + seconds
    while not check():
        if time.monotonic() > deadline:
            raise AssertionError(f"never {what}")
        await asyncio.sleep(0.02)


async def test_an_outage_on_the_fake_discord_counts_no_zero_and_no_rush(env: Env) -> None:
    app = env.discord.applications[SHARED_ID]
    guild = env.discord.add_guild("Outage Community", bots=[SHARED_ID])
    for uid in ("1", "2", "3"):
        guild.members[uid] = {"user": {"id": uid}, "roles": []}
    await env.platform_sql(
        "INSERT INTO bot_guild_routes VALUES ($1, 'ev-a', $2)", guild.id, SHARED_ID
    )
    env.contexts["ev-a"]["flags"] = dict.fromkeys(FLAGS, True)
    directory = Directory(env.deps)
    feeds = Feeds(env.deps, SHARED_ID, directory)
    handled = 0

    async def counting(event: str, data: dict[str, Any]) -> None:
        nonlocal handled
        await feeds.on(event, data)
        handled += 1

    handlers: dict[str, Handler] = dict.fromkeys([*FLAGS, "guild"], counting)
    router = Router(env.deps, SHARED_ID, directory, handlers=handlers)
    down = False
    client = DiscordClient(
        SHARED_ID,
        app.token,
        http=env.discord.http_client(),
        api_url=API,
        connector=failing(env.discord, lambda: down),
        intents=INTENTS,
        on_status=lambda c: None,
        on_dispatch=router.dispatch,
    )

    def ready() -> bool:
        return client.gateway_ready

    feeds.ready = ready
    await client.start()
    try:
        await until(ready, "ready")
        await until(lambda: handled == 1, "saw the guild")
        for uid in ("1", "2", "3"):
            presence = {"guild_id": guild.id, "user": {"id": uid}, "status": "online"}
            await env.discord.gateway.dispatch(SHARED_ID, "PRESENCE_UPDATE", presence)
        await until(lambda: handled == 4, "saw who is online")
        await at(env, feeds, T0 + timedelta(minutes=1, seconds=1))
        assert await minutes(env) == [(T0, 3)]
        # Discord goes away: the connection drops and every reconnect fails.
        down = True
        await env.discord.gateway.disconnect(SHARED_ID)
        await until(lambda: not ready(), "noticed the drop")
        for m in (2, 3, 4):
            await at(env, feeds, T0 + timedelta(minutes=m, seconds=1))
        assert await minutes(env) == [(T0, 3)]
        # Back: the session resumes; the first good minute is not trusted yet.
        down = False
        await until(ready, "ready again")
        for m in (5, 6):
            await at(env, feeds, T0 + timedelta(minutes=m, seconds=1))
        assert await minutes(env) == [(T0, 3), (T0 + timedelta(minutes=5), 3)]
    finally:
        await client.stop()
        router.close()
    # No zero and no jump between the minutes the screens heard of.
    assert [p["online"] for p in of(env, "bot.presence.counted")] == [3, 3]
