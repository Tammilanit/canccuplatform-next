"""A crew reaction in #photos (#912): any emoji by someone with `screen.photos.write` on a message
with a picture puts it on the photo wall as "Send to the screen" does, and the bot marks it ✅;
when the last crew reaction goes, the picture comes off. Anyone else's reaction does nothing and
gets no answer; another channel keeps only the Apps menu. The bot reads the message's
attachments only there and only then (the Message Content intent, D5 amended 2026-11-30)."""

from __future__ import annotations

import logging
from dataclasses import replace
from typing import Any

import httpx
import pytest
from conftest import API, SHARED_ID, Env
from crew import CDN, CREW, PLAYER, STRANGER, Outside, World, buttons, click, make_world, menu
from lanstage_kit import ServiceIdentity, tenant_scope
from lanstage_kit.testing.discord import Intents
from test_framework import BOT_ADMIN, KEY, FakeLook
from test_photos import form

from lanstage_bot.acting import ActingClient
from lanstage_bot.commands import COMMANDS
from lanstage_bot.components import ComponentKeys
from lanstage_bot import photo_reactions
from lanstage_bot.notes import Notes
from lanstage_bot.photo_reactions import NO_PHOTO, PhotoReactions
from lanstage_bot.photos import CREW as PHOTO_CREW
from lanstage_bot.rest import RestClient

PHOTOS = "/api/screen/photos"
RIGHT = "screen.photos.write"
SECOND = "100000000000000904"
BOT_USER = "100000000000000999"


class Room:
    """#photos on the fake Discord, the crew's reactions as the gateway delivers them, and the
    modules behind the bot."""

    def __init__(self, env: Env, world: World, channel: str) -> None:
        self.env, self.world, self.channel = env, world, channel
        self.outside: Outside = world.outside
        http = httpx.AsyncClient(transport=httpx.MockTransport(self.outside))
        self.d = replace(
            env.deps,
            commands=COMMANDS,
            components=ComponentKeys.from_service_key(KEY),
            acting=ActingClient(
                "http://admin",
                ServiceIdentity("bot", KEY),
                BOT_ADMIN,
                http,
                lambda m: f"http://{m}",
            ),
            look=FakeLook(),
            http=http,
            keys=world.keys,
        )
        app = env.discord.applications[SHARED_ID]
        self.rest = RestClient(app.token, http=env.discord.http_client(), api_url=API)

    def post(self, attachments: list[dict[str, Any]] | None = None, channel: str = "") -> str:
        """A person's message with a picture in the channel."""
        where = channel or self.channel
        mid = self.env.discord.snowflake()
        picture = {
            "id": "1",
            "filename": "team.jpg",
            "content_type": "image/jpeg",
            "size": 9,
            "url": CDN,
        }
        message = {
            "id": mid,
            "channel_id": where,
            "content": "Our team after match 2!",
            "timestamp": "2026-11-27T18:24:00+00:00",
            "author": {"id": "100000000000000905", "username": "player_two"},
            "attachments": [picture] if attachments is None else attachments,
        }
        self.env.discord.messages.setdefault(where, []).append(message)
        return mid

    async def react(
        self, mid: str, user: str = CREW, emoji: str = "🔥", *, bot: bool = False, channel: str = ""
    ) -> None:
        member = {"user": {"id": user, "username": "someone", "bot": bot}, "roles": []}
        data = {
            "user_id": user,
            "channel_id": channel or self.channel,
            "message_id": mid,
            "guild_id": "g",
            "member": member,
            "emoji": {"id": None, "name": emoji},
        }
        await self._dispatch("MESSAGE_REACTION_ADD", data)

    async def unreact(self, mid: str, user: str = CREW, emoji: str = "🔥") -> None:
        data = {
            "user_id": user,
            "channel_id": self.channel,
            "message_id": mid,
            "guild_id": "g",
            "emoji": {"id": None, "name": emoji},
        }
        await self._dispatch("MESSAGE_REACTION_REMOVE", data)

    async def clear(self, mid: str, emoji: str | None = None) -> None:
        """A moderator clears the message's reactions, all of them or one emoji's (#928): the
        gateway names no user, and Discord takes the bot's own ✅ with them."""
        data: dict[str, Any] = {"channel_id": self.channel, "message_id": mid, "guild_id": "g"}
        if emoji is None:
            self.env.discord.reactions.pop((self.channel, mid), None)
            await self._dispatch("MESSAGE_REACTION_REMOVE_ALL", data)
        else:
            marks = self.env.discord.reactions.get((self.channel, mid), [])
            marks[:] = [m for m in marks if m != emoji]
            data["emoji"] = {"id": None, "name": emoji}
            await self._dispatch("MESSAGE_REACTION_REMOVE_EMOJI", data)

    async def _dispatch(self, event: str, data: dict[str, Any]) -> None:
        async def context(tenant: str) -> Any:
            return self.env.contexts.get(tenant)

        # A fresh handler each time, as after a restart: only Valkey's keys outlive it.
        with tenant_scope("ev-a"):
            await PhotoReactions(self.d, context, lambda: self.rest)(event, data)

    def marks(self, mid: str) -> list[str]:
        return self.env.discord.reactions.get((self.channel, mid), [])

    def calls(self, method: str) -> list[httpx.Request]:
        """Without the right-proof probe, which every first send makes."""
        return [c for c in self.outside.calls if c.method == method and c.url.path != NO_PHOTO]


@pytest.fixture
async def room(env: Env) -> Room:
    return await photos_room(env, {"screen.photos": True})


async def photos_room(env: Env, flags: dict[str, bool]) -> Room:
    """#photos with two crew members and the photo wall behind it."""
    world = make_world(env, flags)
    guild = env.discord.add_guild("Demo Community", bots=[SHARED_ID])
    channel = env.discord.add_channel(guild.id, "photos")
    await env.sql(
        "ev-a",
        "INSERT INTO bot_purposes (purpose, target_id, updated_at) VALUES ('photos', $1, now())",
        channel,
    )
    world.outside.rights = {CREW: {RIGHT}, SECOND: {RIGHT}}
    world.outside.files[CDN] = b"jpeg-data"
    world.outside.on(
        "screen", "POST", PHOTOS, RIGHT, lambda r: httpx.Response(201, json={"id": "ph1"})
    )
    world.outside.on("screen", "DELETE", f"{PHOTOS}/ph1", RIGHT, None)
    world.outside.on(
        "screen",
        "DELETE",
        NO_PHOTO,
        RIGHT,
        lambda r: httpx.Response(404, json={"error": {"code": "not_found", "message": "x"}}),
    )
    return Room(env, world, channel)


async def test_any_emoji_by_the_crew_puts_the_picture_on_the_wall_and_the_bot_marks_it(
    room: Room,
) -> None:
    mid = room.post()
    await room.react(mid, emoji="🎉")
    [call] = room.calls("POST")
    # As "Send to the screen", but the message's words are never read: no caption, no name.
    assert form(call) == {
        "posted_at": "2026-11-27T18:24:00+00:00",
        "source_ref": mid,
        "file": "jpeg-data",
    }
    assert call.headers["x-lanstage-acting"] == f"acting-{CREW}"
    assert room.marks(mid) == ["✅"]
    assert room.env.discord.messages[room.channel][-1]["id"] == mid  # nothing posted


async def test_the_last_crew_reaction_taken_away_takes_the_picture_off(room: Room) -> None:
    mid = room.post()
    await room.react(mid, emoji="🔥")
    await room.react(mid, emoji="👍")  # the same person again: no second send
    await room.react(mid, user=SECOND)  # another crew member
    await room.react(mid, user=PLAYER)  # an attendee: not crew
    # The attendee is refused at the right check: no send, their reaction holds nothing.
    sent = [c.headers["x-lanstage-acting"] for c in room.calls("POST")]
    assert sent == [f"acting-{CREW}", f"acting-{SECOND}"]
    await room.unreact(mid, emoji="🔥")
    await room.unreact(mid, user=SECOND)
    await room.unreact(mid, user=PLAYER)
    assert room.calls("DELETE") == []
    assert room.marks(mid) == ["✅"]
    await room.unreact(mid, emoji="👍")  # the last crew reaction
    [gone] = room.calls("DELETE")
    assert gone.url.path == f"{PHOTOS}/ph1"
    assert gone.headers["x-lanstage-acting"] == f"acting-{CREW}"
    assert room.marks(mid) == []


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


async def test_a_clear_on_a_message_nobody_holds_does_nothing(room: Room) -> None:
    mid = room.post()
    await room.clear(mid)
    await room.clear(mid, emoji="🔥")
    assert room.outside.calls == []


async def test_a_second_crew_reaction_on_a_photo_on_the_wall_keeps_it_there(room: Room) -> None:
    """The second person's send is Screen's 409 `photo_exists`, which also says they hold the
    right: their reaction counts as the crew's."""
    mid = room.post()
    await room.react(mid)
    exists = {"error": {"code": "photo_exists", "message": "x"}}
    room.outside.on("screen", "POST", PHOTOS, RIGHT, lambda r: httpx.Response(409, json=exists))
    await room.react(mid, user=SECOND)
    await room.unreact(mid)
    assert room.calls("DELETE") == []
    await room.unreact(mid, user=SECOND)
    assert [c.headers["x-lanstage-acting"] for c in room.calls("DELETE")] == [f"acting-{SECOND}"]


async def test_a_reaction_without_the_right_does_nothing_and_says_nothing(
    room: Room, caplog: pytest.LogCaptureFixture
) -> None:
    mid = room.post()
    with caplog.at_level(logging.INFO, logger="lanstage_bot.photo_reactions"):
        await room.react(mid, user=PLAYER)  # signed in, without the right
        await room.react(mid, user=STRANGER)  # no account on the platform
    assert room.marks(mid) == []
    assert room.env.discord.messages[room.channel][-1]["id"] == mid
    assert room.env.discord.interaction_answers == []
    refusals = [r.getMessage() for r in caplog.records]
    assert len(refusals) == 2
    assert "no_right" in refusals[0] and "not_signed_in" in refusals[1]
    assert not any("Our team" in m or "team.jpg" in m for m in refusals)


async def test_a_reaction_without_the_right_reads_and_downloads_nothing(
    room: Room, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def forbidden(*args: Any, **kwargs: Any) -> Any:
        raise AssertionError("the bot touched the message before the right was proved")

    monkeypatch.setattr(room.rest, "request", forbidden)
    monkeypatch.setattr("lanstage_bot.photo_reactions.attachments.download", forbidden)
    mid = room.post()
    await room.react(mid, user=PLAYER)  # signed in, without the right
    await room.react(mid, user=STRANGER)  # no account on the platform
    assert room.calls("POST") == []


async def test_a_reaction_in_another_channel_does_nothing(room: Room) -> None:
    other = room.env.discord.add_channel(next(iter(room.env.discord.guilds.values())).id, "chat")
    mid = room.post(channel=other)
    await room.react(mid, channel=other)
    assert room.outside.calls == []
    assert not [r for r in room.env.discord.requests if "/messages/" in r.path]


async def test_the_bots_own_reaction_and_other_bots_do_nothing(room: Room) -> None:
    mid = room.post()
    room.outside.rights[BOT_USER] = {RIGHT}
    await room.react(mid, user=BOT_USER, emoji="✅", bot=True)
    assert room.outside.calls == []


@pytest.mark.parametrize(
    ("attachments", "logged"),
    [
        ([], "no_picture"),
        (
            [{"id": "1", "filename": "a.txt", "content_type": "text/plain", "url": CDN}],
            "no_picture",
        ),
        (
            [
                {
                    "id": "1",
                    "filename": "big.jpg",
                    "content_type": "image/jpeg",
                    "size": 21 * 1024 * 1024,
                    "url": CDN,
                }
            ],
            "file_too_large",
        ),
    ],
)
async def test_a_message_without_a_picture_or_too_big_is_logged_not_answered(
    room: Room, caplog: pytest.LogCaptureFixture, attachments: list[dict[str, Any]], logged: str
) -> None:
    mid = room.post(attachments)
    with caplog.at_level(logging.INFO, logger="lanstage_bot.photo_reactions"):
        await room.react(mid)
    assert room.calls("POST") == []
    assert room.marks(mid) == []
    assert any(logged in r.getMessage() for r in caplog.records)


async def test_without_the_message_content_intent_nothing_reaches_the_wall(
    room: Room, caplog: pytest.LogCaptureFixture
) -> None:
    """Discord then reads the message back without its attachments: the Apps menu still works
    (its interaction carries them), and the Check names the intent."""
    room.env.discord.applications[SHARED_ID].privileged = Intents.GUILD_MEMBERS
    mid = room.post()
    with caplog.at_level(logging.INFO, logger="lanstage_bot.photo_reactions"):
        await room.react(mid)
    assert room.calls("POST") == []
    assert any("no_picture" in r.getMessage() for r in caplog.records)


async def test_the_menus_remove_takes_the_mark_off_and_ends_the_reactions_hold(
    room: Room,
) -> None:
    mid = room.post()
    await room.react(mid)
    message = room.env.discord.messages[room.channel][-1]
    await room.world.run(menu("Remove from the screen", message, user=CREW))
    assert room.world.shown["content"] == "Removed from the photo wall."
    assert room.marks(mid) == []
    await room.unreact(mid)  # the picture is gone already: nothing more to do
    assert len(room.calls("DELETE")) == 1


async def test_a_remove_while_a_second_crew_send_waits_is_not_undone(room: Room) -> None:
    """The menu's Remove runs beside the reactions' order: one that lands while a second crew
    member's send waits on Screen leaves no stale hold behind saying the picture is up."""
    mid = room.post()
    await room.react(mid)
    notes = Notes(room.world.keys, "ev-a")
    exists = {"error": {"code": "photo_exists", "message": "x"}}

    def removed_meanwhile(request: httpx.Request) -> httpx.Response:
        for kind in ("photo", PHOTO_CREW):  # what Remove takes once the photo is deleted
            room.world.keys.values.pop(notes._key(kind, mid), None)
        return httpx.Response(409, json=exists)

    room.outside.on("screen", "POST", PHOTOS, RIGHT, removed_meanwhile)
    await room.react(mid, user=SECOND)
    with tenant_scope("ev-a"):
        assert await notes.get(PHOTO_CREW, mid) is None
        assert await notes.get("photo", mid) is None


async def test_the_remove_button_after_a_menu_send_leaves_no_mark_behind(room: Room) -> None:
    """A picture sent by the menu has no ✅ and no crew hold; Remove still works as before."""
    mid = room.post()
    message = room.env.discord.messages[room.channel][-1]
    await room.world.run(menu("Send to the screen", message, user=CREW))
    await room.world.run(click(buttons(room.world.shown)["Remove"]["custom_id"], user=CREW))
    assert room.world.shown["content"] == "Removed from the photo wall."
    assert room.marks(mid) == []


async def test_the_photos_channel_is_read_once_per_while_not_per_reaction(
    room: Room, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Every reaction in every channel of a bound guild asks which channel is #photos: kept as
    the routes and flags are, a busy chat costs no tenant query per reaction."""
    reads: list[str] = []
    real = photo_reactions.photos_channel

    async def counted(d: Any, tenant: str) -> str | None:
        reads.append(tenant)
        return await real(d, tenant)

    monkeypatch.setattr(photo_reactions, "photos_channel", counted)
    now = [0.0]

    async def context(tenant: str) -> Any:
        return room.env.contexts.get(tenant)

    handler = PhotoReactions(room.d, context, lambda: room.rest, clock=lambda: now[0])
    elsewhere = {"channel_id": "100000000000000777", "message_id": "1", "guild_id": "g"}
    with tenant_scope("ev-a"):
        for user in (CREW, SECOND, PLAYER):
            await handler("MESSAGE_REACTION_ADD", {**elsewhere, "user_id": user})
        assert reads == ["ev-a"]
        now[0] += 10.0  # a purpose picked since counts once the routes' while is over
        await handler("MESSAGE_REACTION_ADD", {**elsewhere, "user_id": CREW})
    assert reads == ["ev-a", "ev-a"]
    assert room.outside.calls == []
