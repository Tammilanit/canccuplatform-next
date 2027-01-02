"""The Finals teams' rooms when Discord or the crew get in the way (#1731): twelve teams against
Discord's rate limit and its 50 channels a category, a bot that stops between asking Discord and
storing the room, the category changed or deleted in the middle, and no permission to make
rooms, which stops the rooms and nothing else."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import pytest
from conftest import Env
from finals_voice_world import TENANT, Voice, pick, teams, voice_world
from finals_world import played


@pytest.fixture
async def w(env: Env) -> Voice:
    return await voice_world(env)


def count_makes(w: Voice, monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Each channel-making call to Discord, by the name asked for."""
    rest = w.client.rest
    real, asked = rest.request, []

    async def counted(method: str, path: str, **kw: Any) -> Any:
        if method == "POST" and path.endswith("/channels"):
            asked.append(kw["json"]["name"])
        return await real(method, path, **kw)

    monkeypatch.setattr(rest, "request", counted)
    return asked


async def test_twelve_teams_get_their_rooms_once_through_the_rate_limit(
    w: Voice, monkeypatch: pytest.MonkeyPatch
) -> None:
    w.env.discord.bucket_limit, w.env.discord.bucket_window_s = 4, 0.2
    asked = count_makes(w, monkeypatch)
    await w.step(played("twelve", 0))
    assert w.names() == teams(*range(1, 13))
    assert sorted(asked) == sorted(teams(*range(1, 13)))
    await w.tick()
    assert len(asked) == 12  # nothing asked twice


async def test_a_full_category_makes_the_rooms_that_fit_and_the_rest_later(w: Voice) -> None:
    """Discord's limit: 50 channels in a category."""
    crews = [
        w.env.discord.add_channel(w.guild.id, f"crew-{n}", type=2, parent_id=w.category)
        for n in range(45)
    ]
    await w.step(played("twelve", 0))
    assert len(w.rooms()) == 50
    assert len(w.names() & teams(*range(1, 13))) == 5
    for c in crews[:10]:
        del w.guild.channels[c]
    await w.tick()
    assert w.names() >= teams(*range(1, 13))


def store_fails_once(w: Voice, monkeypatch: pytest.MonkeyPatch) -> None:
    """The bot stops after Discord made a room and before its row is stored."""
    db = w.env.deps.db
    real, stores = db.tenant, [0]

    class Hiccup:
        def __init__(self, conn: Any) -> None:
            self.conn = conn

        def __getattr__(self, name: str) -> Any:
            return getattr(self.conn, name)

        async def execute(self, sql: str, *args: Any) -> Any:
            if sql.startswith("UPDATE bot_match_rooms SET channel_id"):
                stores[0] += 1
                if stores[0] == 3:
                    raise RuntimeError("the container stopped")
            return await self.conn.execute(sql, *args)

    @asynccontextmanager
    async def tenant(tenant_id: str | None = None) -> AsyncIterator[Any]:
        async with real(tenant_id) as conn:
            yield Hiccup(conn)

    monkeypatch.setattr(db, "tenant", tenant)


async def test_a_restart_between_asking_and_storing_makes_no_second_room(
    w: Voice, monkeypatch: pytest.MonkeyPatch
) -> None:
    store_fails_once(w, monkeypatch)
    await w.step(played("eight", 0))
    assert len(w.rooms()) == 3  # the third was made; its row stayed pending
    pending = await w.env.fetch(TENANT, "SELECT 1 FROM bot_match_rooms WHERE channel_id IS NULL")
    assert len(pending) == 1
    w.clock.move(minutes=1)
    await w.tick()
    assert w.names() == teams(*range(1, 9))
    assert len(w.rooms()) == 8  # the third one was found, not made again
    stored = await w.env.fetch(TENANT, "SELECT 1 FROM bot_match_rooms WHERE channel_id IS NULL")
    assert stored == []


async def test_the_category_changed_in_the_middle(w: Voice) -> None:
    await w.step(played("eight", 0))
    other = w.env.discord.add_channel(w.guild.id, "Mini tourney", type=4)
    await pick(w.env, other)
    await w.step(played("eight", 3))
    await w.tick()
    w.clock.move(minutes=5)
    await w.tick()
    # The rooms made stay where they are; those still to make go to the new category.
    assert set(w.rooms()) == teams(1, 2, 4, 5, 7, 8)
    await w.step(played("eight", 2))  # an undo: Team 3 and Team 6 play again
    assert set(w.rooms(other)) == teams(3, 6)


async def test_the_category_deleted_in_the_middle(w: Voice) -> None:
    await w.step(played("eight", 0))
    rooms = w.rooms()
    del w.guild.channels[w.category]
    for c in w.guild.channels.values():
        if c.get("parent_id") == w.category:
            c["parent_id"] = None  # Discord keeps a deleted category's channels, uncategorised
    await w.step(played("eight", 3))
    w.clock.move(minutes=5)
    await w.tick()
    left = {c["name"] for c in w.guild.channels.values() if c.get("type") == 2}
    assert left == {n for n in rooms if n not in teams(3, 6)}
    await w.step(played("eight", 2))  # the teams back need a room: nowhere to make it
    left = {c["name"] for c in w.guild.channels.values() if c.get("type") == 2}
    assert left >= teams(1, 2) and not left & teams(3, 6)
    assert w.calls.notified(), "the match messages go on"


async def test_no_permission_stops_the_rooms_and_nothing_else(w: Voice) -> None:
    path = f"/guilds/{w.guild.id}/channels"
    w.env.discord.fail_next(403, path=path, method="POST", times=100)
    await w.step(played("eight", 0))
    assert w.names() == set()
    assert w.calls.notified() == []  # a message waits a little for its room
    w.clock.move(minutes=3)
    await w.step()
    assert len(w.calls.notified()) == 8, "then goes without it"
    assert {e["data"]["room"] for e in w.env.events(TENANT) if "room" in e["data"]} == {None}
    r = await w.live()
    assert r == {"1": False, "2": False}
    w.env.discord.failures.clear()
    w.clock.move(minutes=1)
    await w.tick()
    assert w.names() == teams(*range(1, 9))
