"""Clips and photos for the tournament (#951; contracts/bot.md, Footage): a picture or a clip
posted in #tournaments goes to the tournament's crew queue, a picture a crew member reacts to in
#photos goes there approved too (D32 A), and when a match's scoring starts the bot asks for them
in #tournaments. The bot reads a message's attachments only, never its text."""

from __future__ import annotations

import asyncio
import logging
from dataclasses import replace
from typing import Any

import httpx
import pytest
from conftest import API, NOW, SHARED_ID, Env
from lanstage_kit import Event, ServiceIdentity, tenant_scope
from test_framework import KEY
from test_guild import bound
from test_photo_reactions import photos_room
from test_photos import form

from lanstage_bot import footage_pickup
from lanstage_bot.footage_pickup import FootagePosts, TournamentFootage
from lanstage_bot.rest import RestClient

CLIP = "https://cdn.discordapp.com/attachments/1/2/clutch.mp4"
PICTURE = "https://cdn.discordapp.com/attachments/1/3/team.jpg"
AUTHOR = "100000000000000905"
FOOTAGE = "/internal/tournament/footage"


class Hosts:
    """Discord's file host and the tournament behind the bot."""

    def __init__(self) -> None:
        self.files = {CLIP: b"mp4-bytes", PICTURE: b"jpeg-bytes"}
        self.calls: list[httpx.Request] = []
        self.answer = httpx.Response(201, json={"footage": {"id": "ft_1", "state": "pending"}})
        self.delay, self.downloading, self.most_at_once = 0.0, 0, 0

    async def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.host.endswith("discordapp.com"):
            self.downloading += 1
            self.most_at_once = max(self.most_at_once, self.downloading)
            await asyncio.sleep(self.delay)
            self.downloading -= 1
            found = self.files.get(str(request.url))
            return httpx.Response(200, content=found) if found else httpx.Response(404)
        self.calls.append(request)
        return self.answer


class Channel:
    def __init__(
        self, env: Env, guild: str, channel: str, hosts: Hosts, posts: FootagePosts
    ) -> None:
        self.env, self.guild, self.channel, self.hosts, self.posts = (
            env,
            guild,
            channel,
            hosts,
            posts,
        )

    def message(self, attachments: list[dict[str, Any]], channel: str = "") -> str:
        where = channel or self.channel
        mid = self.env.discord.snowflake()
        self.env.discord.messages.setdefault(where, []).append(
            {
                "id": mid,
                "channel_id": where,
                "content": "look at this one https://elsewhere.example",
                "timestamp": "2026-11-27T18:24:00+00:00",
                "author": {"id": AUTHOR, "username": "player_two"},
                "attachments": attachments,
            }
        )
        return mid

    async def created(self, mid: str, *, bot: bool = False, channel: str = "") -> None:
        """MESSAGE_CREATE as the gateway delivers it without the Message Content intent."""
        data = {
            "id": mid,
            "channel_id": channel or self.channel,
            "guild_id": "g",
            "author": {"id": AUTHOR, "bot": bot},
            "attachments": [],
        }
        with tenant_scope("ev-a"):
            await self.posts("MESSAGE_CREATE", data)
        await self.posts.settled()


def attachment(url: str, kind: str, size: int = 9) -> dict[str, Any]:
    return {
        "id": "1",
        "filename": url.rsplit("/", 1)[1],
        "content_type": kind,
        "size": size,
        "url": url,
    }


@pytest.fixture
async def room(env: Env) -> Channel:
    guild = env.discord.add_guild("Demo Community", bots=[SHARED_ID])
    channel = env.discord.add_channel(guild.id, "tournaments")
    await env.sql(
        "ev-a",
        "INSERT INTO bot_purposes (purpose, target_id, updated_at) VALUES ('tournaments', $1, $2)",
        channel,
        NOW,
    )
    env.contexts["ev-a"]["flags"] = {"tournament.enabled": True}
    hosts = Hosts()
    http = httpx.AsyncClient(transport=httpx.MockTransport(hosts))
    footage = TournamentFootage("http://tournament", ServiceIdentity("bot", KEY), http)
    d = replace(env.deps, http=http, footage=footage)
    app = env.discord.applications[SHARED_ID]
    rest = RestClient(app.token, http=env.discord.http_client(), api_url=API)

    async def context(tenant: str) -> Any:
        return env.contexts.get(tenant)

    return Channel(env, guild.id, channel, hosts, FootagePosts(d, context, lambda: rest))


async def test_a_clip_posted_in_tournaments_goes_to_the_crew_queue(room: Channel) -> None:
    mid = room.message([attachment(CLIP, "video/mp4")])
    await room.created(mid)
    [call] = room.hosts.calls
    assert call.url.path == FOOTAGE
    assert call.url.params["tenant_id"] == "ev-a"
    assert call.headers["x-lanstage-service"].startswith("v1.bot.tournament.")
    # The attachment only: the message's words are never read or sent.
    assert form(call) == {
        "source": "discord",
        "source_ref": mid,
        "discord_user_id": AUTHOR,
        "file": "mp4-bytes",
    }


async def test_only_a_person_s_picture_or_clip_in_tournaments_is_taken(room: Channel) -> None:
    other = room.env.discord.add_channel(room.guild, "chat")
    await room.created(room.message([attachment(CLIP, "video/mp4")]), bot=True)
    await room.created(room.message([attachment(CLIP, "video/mp4")], channel=other), channel=other)
    await room.created(room.message([]))
    await room.created(room.message([attachment(CLIP, "application/pdf")]))
    elsewhere = attachment("https://files.example/clip.mp4", "video/mp4")
    await room.created(room.message([elsewhere]))
    too_big = attachment(CLIP, "video/mp4", size=200 * 1024 * 1024 + 1)
    await room.created(room.message([too_big]))
    assert room.hosts.calls == []
    room.env.contexts["ev-a"]["flags"] = {}
    await room.created(room.message([attachment(PICTURE, "image/jpeg")]))
    assert room.hosts.calls == []


async def test_a_message_already_in_the_queue_is_only_logged(
    room: Channel, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO, logger="lanstage_bot.footage_pickup")
    body = {"error": {"code": "footage_exists", "message": "x"}}
    room.hosts.answer = httpx.Response(409, json=body)
    await room.created(room.message([attachment(PICTURE, "image/jpeg")]))
    assert len(room.hosts.calls) == 1
    assert "footage_exists" in caplog.text


async def test_scoring_started_asks_for_photos_and_clips_once(env: Env) -> None:
    guild = await bound(env)
    channel = env.discord.add_channel(guild.id, "tournaments")
    await env.sql(
        "ev-a",
        "INSERT INTO bot_purposes (purpose, target_id, updated_at) VALUES ('tournaments', $1, $2)",
        channel,
        NOW,
    )
    env.contexts["ev-a"]["flags"] = {"tournament.enabled": True}
    env.contexts["ev-a"]["primary_hostname"] = "a.example.test"
    data = {"session_id": "ts_1", "match_id": "ts_1-m1", "voice_channel_ids": []}
    started = Event(
        "e1", "tournament.scoring.started", 1, NOW.isoformat(), "tournament", data, tenant="ev-a"
    )
    await footage_pickup.on_tournament(env.deps, started)
    again = replace(started, id="e2", data={**data, "match_id": "ts_1-m2"})
    await footage_pickup.on_tournament(env.deps, again)  # the next match of a bracket
    [post] = env.discord.messages[channel]
    # The hub's page as a link button, not a raw address in the text (#1089).
    link = "https://a.example.test/tournament/footage?session=ts_1"
    assert "https://" not in post["content"]
    [[button]] = [row["components"] for row in post["components"]]
    assert (button["type"], button["style"], button["url"]) == (2, 5, link)
    assert post["allowed_mentions"] == {"parse": []}
    assert post["content"] == (
        "The scores are being settled. Got a photo or a clip of that match? Post it here or"
        " share it on the hub."
    )
    assert button["label"] == "Share on the hub"
    env.deps.event_settings.values["language"] = "fi"  # #1607: the event's language
    finnish = replace(started, id="e4", data={**data, "session_id": "ts_3"})
    await footage_pickup.on_tournament(env.deps, finnish)
    asked = env.discord.messages[channel][-1]
    assert asked["content"] == (
        "Tuloksia ratkaistaan. Onko sinulla kuva tai video siitä ottelusta? Lähetä se tähän tai"
        " jaa se hubissa."
    )
    assert asked["components"][0]["components"][0]["label"] == "Jaa hubissa"
    del env.discord.messages[channel][-1]
    env.contexts["ev-a"]["flags"] = {}
    other = replace(started, id="e3", data={**data, "session_id": "ts_2"})
    await footage_pickup.on_tournament(env.deps, other)
    assert len(env.discord.messages[channel]) == 1


async def test_a_picture_the_crew_puts_on_the_wall_is_also_approved_footage(env: Env) -> None:
    """D32 A: one store. The picture's poster is the sender, never the crew member who reacted;
    the tournament marks it approved by its source."""
    photos = await photos_room(env, {"screen.photos": True, "tournament.enabled": True})
    hosts = Hosts()
    tournament = httpx.AsyncClient(transport=httpx.MockTransport(hosts))
    footage = TournamentFootage("http://tournament", ServiceIdentity("bot", KEY), tournament)
    photos.d = replace(photos.d, footage=footage)
    mid = photos.post()
    await photos.react(mid)
    await photos.react(mid, emoji="👍")  # held already: nothing sent again
    [call] = hosts.calls
    assert call.url.path == FOOTAGE
    assert form(call) == {
        "source": "photos",
        "source_ref": mid,
        "discord_user_id": AUTHOR,
        "file": "jpeg-data",
    }
    photos.env.contexts["ev-a"]["flags"] = {"screen.photos": True}
    await photos.react(photos.post())
    assert len(hosts.calls) == 1  # on the wall, but no tournament tonight


async def test_clips_posted_at_once_are_downloaded_one_at_a_time(room: Channel) -> None:
    """#1258: each clip may be 200 MB; several posted at once never sit in the container's memory
    together, so a burst cannot get the bot killed (and Discord dropped for every event)."""
    clips = [f"https://cdn.discordapp.com/attachments/1/{n}/clip{n}.mp4" for n in range(4)]
    room.hosts.files.update({url: b"mp4-bytes" for url in clips})
    room.hosts.delay = 0.02
    mids = [room.message([attachment(url, "video/mp4")]) for url in clips]
    with tenant_scope("ev-a"):
        for mid in mids:
            data = {
                "id": mid,
                "channel_id": room.channel,
                "guild_id": "g",
                "author": {"id": AUTHOR},
            }
            await room.posts("MESSAGE_CREATE", data)
    await room.posts.settled()
    assert room.hosts.most_at_once == 1
    assert sorted(form(c)["source_ref"] for c in room.hosts.calls) == sorted(mids)
