"""The crew's Finals messages (contracts/bot.md, Finals posts), in the `alerts` channel, once
each: sign-up full (again only after it dropped below and filled again, at most once an hour),
and two different reports a minute after they were first seen; none for a season deleted or
cancelled, or a match decided, meanwhile."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

import httpx
import pytest
from conftest import NOW, Env
from finals_world import World, changed, played, signup, world

FULL = "Sign-up is full: confirm the teams"
DISPUTED = "Two teams reported different results in Round 2, match 1"


class Clock:
    def __init__(self) -> None:
        self.now = NOW

    def __call__(self) -> datetime:
        return self.now

    def on(self, **delta: float) -> None:
        self.now += timedelta(**delta)


@pytest.fixture
async def w(env: Env) -> World:
    return await world(env)


@pytest.fixture
def clock(env: Env) -> Clock:
    found = Clock()
    env.deps.now = found
    return found


def crew(w: World) -> list[str]:
    return [p["content"] for p in w.crew()]


def disputed(games: int = 2, match_id: int = 3) -> dict[str, object]:
    return changed(played("eight", games), match_id, reportedBy=[2, 6], disputed=True)


async def test_full_is_told_once_when_sign_up_reaches_its_places(w: World, clock: Clock) -> None:
    await w.step(signup(23))
    assert crew(w) == []
    clock.on(seconds=30)
    await w.step(signup(24))
    await w.step(signup(26))  # reserves: still full, nothing more
    assert crew(w) == [f"**Finals · Frost Open** · {FULL}"]
    assert w.crew()[0]["allowed_mentions"] == {"parse": []}


async def test_full_again_only_after_a_drop_and_an_hour(w: World, clock: Clock) -> None:
    await w.step(signup(24))
    clock.on(minutes=10)
    await w.step(signup(23))
    clock.on(minutes=10)
    await w.step(signup(24))  # filled again within the hour: not told
    assert len(crew(w)) == 1
    clock.on(minutes=50)
    await w.step(signup(23))
    clock.on(seconds=30)
    await w.step(signup(24))
    assert len(crew(w)) == 2


async def test_two_different_reports_are_told_after_a_minute(w: World, clock: Clock) -> None:
    await w.step(played("eight", 2))
    await w.step(disputed())
    assert crew(w) == []
    clock.on(seconds=30)
    await w.step()
    assert crew(w) == []
    clock.on(seconds=31)
    await w.step()
    clock.on(seconds=30)
    await w.step()
    assert crew(w) == [f"**Finals · Frost Open** · {DISPUTED}"]


async def test_a_dispute_open_when_the_app_is_connected_is_not_told(w: World, clock: Clock) -> None:
    await w.env.sql("ev-a", "DELETE FROM bot_finals_state")  # the next read is the first
    await w.step(disputed())
    clock.on(seconds=30)
    await w.step()
    clock.on(minutes=2)
    await w.step()
    assert crew(w) == []


async def test_a_dispute_decided_within_the_minute_is_not_told(w: World, clock: Clock) -> None:
    await w.step(disputed())
    clock.on(seconds=30)
    await w.step(played("eight", 3))  # the second of two equal reports decided it
    clock.on(seconds=40)
    await w.step()
    assert crew(w) == []


@pytest.mark.parametrize("gone", ["deleted", "cancelled"])
async def test_a_season_gone_while_a_message_waits_sends_none(
    w: World, clock: Clock, gone: str
) -> None:
    await w.step(disputed())
    clock.on(seconds=30)
    if gone == "deleted":
        w.app.answer = None
        await w.step()
    else:
        await w.step(played("eight", 2, state="cancelled") | {"matches": []})
    clock.on(minutes=2)
    await w.step()
    assert crew(w) == []


async def test_a_season_deleted_before_its_full_message_went_sends_none(
    w: World, clock: Clock
) -> None:
    real = w.env.deps.discord.as_bot
    w.env.deps.discord.as_bot = _down  # type: ignore[method-assign]
    await w.step(signup(24))
    w.app.answer = None
    await w.step()
    w.env.deps.discord.as_bot = real  # type: ignore[method-assign]
    await w.step()
    assert crew(w) == []


async def test_a_hostile_name_in_a_crew_message_pings_nobody_and_links_nowhere(
    w: World,
) -> None:
    await w.step(signup(24, name="@everyone <@&456> https://evil.example/x"))
    [post] = w.crew()
    assert post["allowed_mentions"] == {"parse": []}
    assert "evil.example" not in post["content"]


async def test_crew_messages_do_not_wait_for_the_switch(env: Env, clock: Clock) -> None:
    w = await world(env, command=False)
    await w.step(signup(24))
    assert len(crew(w)) == 1 and w.posts() == []


async def _down(*args: Any, **kw: Any) -> httpx.Response:
    return httpx.Response(503, json={})
