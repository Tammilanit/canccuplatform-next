"""A moderator clearing a message's reactions in #photos (#928), all of them or one emoji's: the
picture comes off once no crew reaction is left, as a cleared crew member who still holds the
right, and a cleared ✅ comes back while the crew holds the picture. And the channel check every
reaction makes, kept as the routes are (test_photo_reactions.py has the reactions themselves)."""

from __future__ import annotations

from typing import Any

import httpx
import pytest
from conftest import Env
from crew import CREW, PLAYER
from lanstage_kit import tenant_scope
from lanstage_kit.testing import tenant_event
from test_photo_reactions import PHOTOS, RIGHT, SECOND, Room, photos_room

from lanstage_bot import directory as kept
from lanstage_bot.lifecycle import on_bot
from lanstage_bot.photo_reactions import PhotoReactions
from lanstage_bot.router import Directory


@pytest.fixture
async def room(env: Env) -> Room:
    return await photos_room(env, {"screen.photos": True})


async def test_clearing_all_reactions_takes_the_picture_off(room: Room) -> None:
    """#928: a moderator's clear leaves no crew reaction, so the picture comes off, as the crew
    member who reacted last; the next crew reaction sends it again."""
    mid = room.post()
    await room.react(mid)
    exists = {"error": {"code": "photo_exists", "message": "x"}}
    room.outside.on("screen", "POST", PHOTOS, RIGHT, lambda r: httpx.Response(409, json=exists))
    await room.react(mid, user=SECOND, emoji="👍")
    await room.clear(mid)
    [gone] = room.calls("DELETE")
    assert gone.url.path == f"{PHOTOS}/ph1"
    assert gone.headers["x-lanstage-acting"] == f"acting-{SECOND}"
    assert room.marks(mid) == []
    room.outside.on(
        "screen", "POST", PHOTOS, RIGHT, lambda r: httpx.Response(201, json={"id": "ph1"})
    )
    await room.react(mid)
    assert len(room.calls("POST")) == 3
    assert room.marks(mid) == ["✅"]


async def test_clearing_one_emoji_takes_the_picture_off_only_when_no_crew_reaction_is_left(
    room: Room,
) -> None:
    """#928: the emoji's crew reactions go; another emoji of the crew keeps the picture."""
    mid = room.post()
    await room.react(mid, emoji="🔥")
    await room.react(mid, user=SECOND, emoji="🔥")
    await room.react(mid, emoji="👍")
    await room.clear(mid, emoji="🔥")
    assert room.calls("DELETE") == []
    assert room.marks(mid) == ["✅"]
    await room.clear(mid, emoji="🎉")  # no crew reaction of that emoji: nothing changes
    assert room.calls("DELETE") == []
    await room.clear(mid, emoji="👍")
    [gone] = room.calls("DELETE")
    assert gone.headers["x-lanstage-acting"] == f"acting-{CREW}"
    assert room.marks(mid) == []


async def test_clearing_the_marks_emoji_puts_the_mark_back_while_the_crew_holds_it(
    room: Room,
) -> None:
    """Discord takes the bot's ✅ with the ✅ clear; another crew emoji keeps the picture on the
    wall, so the mark comes back."""
    mid = room.post()
    await room.react(mid, emoji="🔥")
    await room.react(mid, user=SECOND, emoji="✅")
    await room.clear(mid, emoji="✅")
    assert room.calls("DELETE") == []
    assert room.marks(mid) == ["✅"]


async def test_a_clear_takes_the_picture_off_as_another_cleared_crew_member_when_one_cannot(
    room: Room,
) -> None:
    mid = room.post()
    await room.react(mid)
    exists = {"error": {"code": "photo_exists", "message": "x"}}
    room.outside.on("screen", "POST", PHOTOS, RIGHT, lambda r: httpx.Response(409, json=exists))
    await room.react(mid, user=SECOND, emoji="👍")
    room.outside.rights[SECOND] = set()  # the last to react lost the right since
    await room.clear(mid)
    tried = [(c.url.path, c.headers["x-lanstage-acting"]) for c in room.calls("DELETE")]
    assert tried[-1] == (f"{PHOTOS}/ph1", f"acting-{CREW}")
    assert room.marks(mid) == []


async def test_a_clear_that_cannot_take_the_picture_off_puts_the_mark_back(room: Room) -> None:
    """#1417: when no cleared crew member can take the picture off (all lost the right), it stays
    on the wall; Discord took the bot's ✅ with the clear, so the mark comes back with it."""
    mid = room.post()
    await room.react(mid)
    room.outside.rights[CREW] = set()
    await room.clear(mid)
    assert room.marks(mid) == ["✅"]


async def test_a_clear_on_a_message_nobody_holds_does_nothing(room: Room) -> None:
    mid = room.post()
    await room.clear(mid)
    await room.clear(mid, emoji="🔥")
    assert room.outside.calls == []


async def test_the_photos_channel_is_read_once_per_while_not_per_reaction(
    room: Room, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Every reaction in every channel of a bound guild asks which channel is #photos: kept as
    the routes and flags are, a busy chat costs no tenant query per reaction."""
    reads: list[str] = []
    real = kept.photos_channel

    async def counted(d: Any, tenant: str) -> str | None:
        reads.append(tenant)
        return await real(d, tenant)

    monkeypatch.setattr(kept, "photos_channel", counted)
    now = [0.0]

    async def context(tenant: str) -> Any:
        return room.env.contexts.get(tenant)

    directory = Directory(room.d, clock=lambda: now[0])
    handler = PhotoReactions(room.d, context, lambda: room.rest, directory.photos_channel)
    elsewhere = {"channel_id": "100000000000000777", "message_id": "1", "guild_id": "g"}
    with tenant_scope("ev-a"):
        for user in (CREW, SECOND, PLAYER):
            await handler("MESSAGE_REACTION_ADD", {**elsewhere, "user_id": user})
        assert reads == ["ev-a"]
        now[0] += 10.0  # a purpose picked elsewhere counts once the routes' while is over
        await handler("MESSAGE_REACTION_ADD", {**elsewhere, "user_id": CREW})
    assert reads == ["ev-a", "ev-a"]
    assert room.outside.calls == []


async def test_a_purpose_change_reaches_the_kept_photos_channel_at_once(room: Room) -> None:
    """#1417: the kept channel outlived a pick for up to FRESH_S, so the crew's reactions in the
    old channel still sent pictures and those in the new one were ignored. `bot.purposes.changed`
    reaches every container's directory, as the tenants events do."""
    directory = Directory(room.d, clock=lambda: 0.0)
    assert await directory.photos_channel("ev-a") == room.channel
    moved = "100000000000000778"
    await room.env.sql("ev-a", "UPDATE bot_purposes SET target_id = $1", moved)
    await on_bot(directory, tenant_event("ev-a", "bot.purposes.changed"))
    assert await directory.photos_channel("ev-a") == moved
