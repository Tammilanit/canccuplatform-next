"""A mini tourney with its teams' voice rooms (#1731): the match messages' world (players on
Discord, a clock, the `/finals` switch on) with the `finals_voice` category bound, the client held
here, the rooms' voice state (RoomWatch) and the Finals rooms' tick."""

from __future__ import annotations

import asyncio
from collections import defaultdict
from typing import Any

from conftest import API, SHARED_ID, Env
from finals_calls_world import Calls, calls_world, discord_of
from lanstage_kit import tenant_scope
from lanstage_kit.testing.discord import FakeGuild
from test_dms import HeldClient
from test_finals_reader import internal
from test_framework import FakeLook

from lanstage_bot.finals_voice import FinalsVoice
from lanstage_bot.rest import RestClient
from lanstage_bot.room_watch import RoomWatch

TENANT = "ev-a"


class Voice:
    def __init__(self, calls: Calls, guild: FakeGuild, category: str) -> None:
        self.calls, self.env, self.clock = calls, calls.env, calls.clock
        self.guild, self.category = guild, category
        d = self.env.deps
        app = self.env.discord.applications[SHARED_ID]
        rest = RestClient(app.token, http=self.env.discord.http_client(), api_url=API)
        self.client = HeldClient(rest)
        d.look, d.held = FakeLook(), {SHARED_ID: self.client}.get
        self.watch = RoomWatch(d)
        locks: dict[str, asyncio.Lock] = defaultdict(asyncio.Lock)
        self.voice = FinalsVoice(d, self.watch, locks.__getitem__)

    async def step(self, raw: dict[str, Any] | None = None) -> None:
        """One read of the app (its news, posts and match messages), then the rooms' tick."""
        await self.calls.step(raw)
        await self.tick()

    async def tick(self) -> None:
        # Discord stamps a new room's id with its own clock, which a pending room's search reads.
        self.env.discord.ids_at(self.clock.at)
        await self.voice.tick(SHARED_ID)

    def rooms(self, category: str | None = None) -> dict[str, str]:
        """The rooms in the category: name → channel id."""
        where = category or self.category
        chans = self.guild.channels.values()
        return {c["name"]: c["id"] for c in chans if c.get("parent_id") == where}

    def names(self) -> set[str]:
        return set(self.rooms())

    async def join(self, team: int, count: int, *, first: int = 0) -> None:
        """`count` of the team's players go into its room (they are in the guild)."""
        room = self.rooms()[f"Finals · Team {team}"]
        for i in range(first, first + count):
            self.env.discord.join_voice(self.guild.id, discord_of(team, i), room)
        await self.gateway()

    async def leave(self, team: int, count: int = 3) -> None:
        for i in range(count):
            self.env.discord.join_voice(self.guild.id, discord_of(team, i), None)
        await self.gateway()

    async def gateway(self) -> None:
        """What the gateway tells the holder of voice: the guild's snapshot."""
        with tenant_scope(TENANT):
            voice = self.guild.as_payload()["voice_states"]
            await self.watch.on("GUILD_CREATE", {"id": self.guild.id, "voice_states": voice})

    async def live(self) -> dict[str, bool]:
        """Each open match's `live` in the internal read."""
        r = await internal(self.env)
        assert r.status_code == 200, r.text
        rounds = r.json()["finals"]["rounds"]
        return {m["id"]: m["live"] for x in rounds for m in x["matches"] if "live" in m}


async def voice_world(env: Env, *, bound: bool = True) -> Voice:
    calls = await calls_world(env)
    guild = env.discord.guilds[next(iter(env.discord.guilds))]
    category = env.discord.add_channel(guild.id, "Finals voice", type=4)
    if bound:
        await pick(env, category)
    return Voice(calls, guild, category)


async def pick(env: Env, category: str) -> None:
    await env.sql(
        TENANT,
        "INSERT INTO bot_purposes (purpose, target_id, updated_at) VALUES ($1, $2, now())"
        " ON CONFLICT (tenant_id, purpose) DO UPDATE SET target_id = EXCLUDED.target_id",
        "finals_voice",
        category,
    )


def teams(*numbers: int) -> set[str]:
    return {f"Finals · Team {n}" for n in numbers}
