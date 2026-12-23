"""A bound guild with a tournament on, for the bot's tournament side (#129): the `match_voice`
category, the `tournaments` channel, eight players (seven in voice in a lounge) and the bot's
answers to the matches module's requests, sent as the matches events they are."""

from __future__ import annotations

import itertools
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

import pytest
from conftest import API, NOW, SHARED_ID, Env
from lanstage_kit import Event, tenant_scope
from lanstage_kit.testing.discord import FakeGuild
from test_dms import HeldClient
from test_framework import FakeLook
from test_guild import bound

from lanstage_bot.match_voice import MatchVoice
from lanstage_bot.rest import RestClient
from lanstage_bot.room_watch import RoomWatch

TENANT = "ev-a"
HOST = "a.example.test"
RUN = "run_cup"


@dataclass
class World:
    env: Env
    guild: FakeGuild
    category: str
    tournaments: str
    lounge: str
    players: list[str]
    """Discord ids; the last one is not in voice."""
    client: HeldClient
    held: dict[str, HeldClient]
    watch: RoomWatch
    voice: MatchVoice
    clock: list[datetime] = field(default_factory=lambda: [NOW])
    ids: Any = field(default_factory=lambda: itertools.count(1))

    def later(self, minutes: float) -> None:
        self.clock[0] += timedelta(minutes=minutes)

    def person(self, n: int) -> dict[str, Any]:
        return {"user_id": f"u_{n}", "discord_user_id": self.players[n], "name": f"Player {n}"}

    async def send(
        self, what: str, request: str, match: str | None = None, /, **data: Any
    ) -> Event:
        """One matches request, as `discord.ts` sends it."""
        body = {"run_id": RUN, "revision": 3, "request_id": request, "match_id": match, **data}
        event = Event(f"e{next(self.ids)}", f"matches.run.{what}", 1, self.clock[0].isoformat(),
                      "matches", body, tenant=TENANT)  # fmt: skip
        await self.again(event)
        return event

    async def send_failing(
        self, what: str, request: str, match: str | None = None, /, **data: Any
    ) -> Event:
        """`send`, for a request whose work raises once: returns its envelope for the retry."""
        body = {"run_id": RUN, "revision": 3, "request_id": request, "match_id": match, **data}
        event = Event(f"e{next(self.ids)}", f"matches.run.{what}", 1, self.clock[0].isoformat(),
                      "matches", body, tenant=TENANT)  # fmt: skip
        with pytest.raises(RuntimeError):
            await self.again(event)
        return event

    async def again(self, event: Event) -> None:
        """The same envelope delivered once more, or for the first time."""
        await self.voice.on_matches(event)

    async def gateway(self) -> None:
        """What Discord's gateway tells the holder about voice after the bot's moves."""
        with tenant_scope(TENANT):
            snapshot = {
                "id": self.guild.id,
                "voice_states": self.guild.as_payload()["voice_states"],
            }
            await self.watch.on("GUILD_CREATE", snapshot)

    def answers(self, kind: str) -> list[dict[str, Any]]:
        return [e["data"] for e in self.env.events(TENANT) if e["type"] == f"bot.{kind}"]

    def rooms(self) -> dict[str, str]:
        """The match_voice category's rooms: name → channel id."""
        chans = self.guild.channels.values()
        return {c["name"]: c["id"] for c in chans if c.get("parent_id") == self.category}


async def match_world(env: Env) -> World:
    guild = await bound(env)
    fake = env.discord
    # The rooms carry the test clock's time in their ids, as a pending room's search reads it.
    fake.ids_at(NOW)
    category = fake.add_channel(guild.id, "Match voice", type=4)
    tournaments = fake.add_channel(guild.id, "tournaments")
    lounge = fake.add_channel(guild.id, "Lounge", type=2)
    for purpose, target in (("match_voice", category), ("tournaments", tournaments)):
        await env.sql(
            TENANT,
            "INSERT INTO bot_purposes (purpose, target_id, updated_at) VALUES ($1, $2, $3)",
            purpose,
            target,
            NOW,
        )
    players = []
    for n in range(8):
        user = fake.add_user(f"Player {n}")
        fake.add_member(guild.id, user.id)
        players.append(user.id)
        if n < 7:
            fake.join_voice(guild.id, user.id, lounge)
    ctx = env.contexts[TENANT]
    ctx["primary_hostname"] = HOST
    ctx["flags"] = {"tournament.enabled": True}
    app = fake.applications[SHARED_ID]
    client = HeldClient(RestClient(app.token, http=fake.http_client(), api_url=API))
    held = {SHARED_ID: client}
    d = env.deps
    d.look, d.held = FakeLook(), held.get
    clock = [NOW]
    d.now = lambda: clock[0]
    watch = RoomWatch(d)
    world = World(
        env, guild, category, tournaments, lounge, players, client, held, watch,
        MatchVoice(d, watch), clock,
    )  # fmt: skip
    await world.gateway()
    return world
