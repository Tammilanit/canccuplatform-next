"""`FakeDiscord`: the state a test sets up, its REST app and its gateway."""

from __future__ import annotations

import itertools
import secrets
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

import httpx

from .gateway import FakeGateway
from .model import (
    FakeApplication,
    FakeGrant,
    FakeGuild,
    FakeRequest,
    FakeUser,
    Intents,
    ScriptedFailure,
)


DISCORD_EPOCH_MS = 1420070400000


@dataclass
class _Window:
    started: float
    used: int


class FakeDiscord:
    """Discord's REST API v10 and gateway, as far as the bot uses them, with the rate limits and
    failures a bot must survive. Ids are snowflake-shaped placeholders, never real ones."""

    def __init__(
        self,
        *,
        gateway_url: str = "ws://fake-discord.test/gateway",
        bucket_limit: int = 50,
        bucket_window_s: float = 1.0,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.gateway_url = gateway_url
        self.bucket_limit = bucket_limit
        self.bucket_window_s = bucket_window_s
        self.clock = clock
        self.applications: dict[str, FakeApplication] = {}
        self.guilds: dict[str, FakeGuild] = {}
        self.messages: dict[str, list[dict[str, Any]]] = {}
        self.pins: dict[str, list[str]] = {}
        """Per channel, the pinned messages' ids."""
        self.reactions: dict[tuple[str, str], list[str]] = {}
        """(channel, message) → the emoji the bot itself reacted with, in order."""
        self.dm_channels: dict[str, str] = {}
        """A direct-message channel's id → the person it reaches."""
        self.requests: list[FakeRequest] = []
        self.failures: list[ScriptedFailure] = []
        self.users: dict[str, FakeUser] = {}
        self.codes: dict[str, FakeGrant] = {}
        self.bearers: dict[str, FakeGrant] = {}
        self.interaction_answers: list[tuple[str, Any]] = []
        self.interaction_edits: list[tuple[str, Any]] = []
        """(interaction token, body) of every edit of an answer, in order."""
        self._windows: dict[tuple[str, str, str], _Window] = {}
        self._ids = itertools.count(100000000000000100)
        self.gateway = FakeGateway(lambda: self.applications, lambda: self.guilds, gateway_url)

    def snowflake(self) -> str:
        return str(next(self._ids))

    def ids_at(self, when: datetime) -> None:
        """The ids made from now on carry `when` as their creation time, as Discord's snowflakes
        do (milliseconds since 2015 in the top bits), for code that reads a channel's age."""
        ms = int(when.timestamp() * 1000) - DISCORD_EPOCH_MS
        self._ids = itertools.count(ms << 22 | next(self._ids) % (1 << 22))

    def delete_message(self, channel_id: str, message_id: str) -> None:
        """Someone in the guild deleted the message."""
        kept = [m for m in self.messages.get(channel_id, []) if m["id"] != message_id]
        self.messages[channel_id] = kept
        self.unpin(channel_id, message_id)

    def unpin(self, channel_id: str, message_id: str) -> None:
        """Someone in the guild unpinned the message."""
        self.pins[channel_id] = [m for m in self.pins.get(channel_id, []) if m != message_id]

    def dms(self, user_id: str) -> list[dict[str, Any]]:
        """The direct messages the person got, in order."""
        channels = [c for c, u in self.dm_channels.items() if u == user_id]
        return [m for c in channels for m in self.messages.get(c, [])]

    def add_application(
        self,
        name: str,
        *,
        id: str | None = None,
        token: str | None = None,
        client_secret: str | None = None,
        privileged: int = Intents.PRIVILEGED,
    ) -> FakeApplication:
        app_id = id or self.snowflake()
        app = FakeApplication(
            id=app_id,
            name=name,
            # As long as a real token, so a length check treats it as one.
            token=token or f"fake.{app_id}.{secrets.token_urlsafe(32)}",
            client_secret=client_secret or secrets.token_urlsafe(24),
            bot_user_id=self.snowflake(),
            privileged=privileged,
        )
        self.applications[app.id] = app
        return app

    def add_guild(
        self, name: str, *, bots: list[str] | None = None, owner_id: str | None = None
    ) -> FakeGuild:
        guild_id = self.snowflake()
        everyone = {
            "id": guild_id,
            "name": "@everyone",
            "position": 0,
            "permissions": "0",
            "managed": False,
        }
        owner = owner_id or self.snowflake()
        guild = FakeGuild(guild_id, name, owner, set(bots or []), roles={guild_id: everyone})
        self.guilds[guild.id] = guild
        return guild

    def add_user(self, username: str) -> FakeUser:
        user = FakeUser(self.snowflake(), username)
        self.users[user.id] = user
        return user

    def add_member(self, guild_id: str, user_id: str, *, permissions: int = 0) -> None:
        user = self.users[user_id]
        self.guilds[guild_id].members[user_id] = {
            "user": {"id": user.id, "username": user.username},
            "roles": [],
            "permissions": str(permissions),
        }

    def authorize(
        self, application_id: str, user_id: str, guild_id: str | None, *, add_bot: bool = True
    ) -> str:
        """The person said yes on Discord's authorize page: the code Discord sends back, with the
        bot added to the guild they picked, as a bot install does."""
        if guild_id is not None and add_bot:
            self.guilds[guild_id].bots.add(application_id)
        code = secrets.token_urlsafe(16)
        self.codes[code] = FakeGrant(application_id, user_id, guild_id)
        return code

    def add_channel(
        self,
        guild_id: str,
        name: str,
        *,
        type: int = 0,
        overwrites: list[dict[str, Any]] | None = None,
        parent_id: str | None = None,
    ) -> str:
        channel_id = self.snowflake()
        self.guilds[guild_id].channels[channel_id] = {
            "id": channel_id,
            "guild_id": guild_id,
            "name": name,
            "type": type,
            "parent_id": parent_id,
            "position": len(self.guilds[guild_id].channels),
            "permission_overwrites": list(overwrites or []),
        }
        return channel_id

    def join_voice(self, guild_id: str, user_id: str, channel_id: str | None) -> dict[str, Any]:
        """The person joined a voice channel (None: left voice): the VOICE_STATE_UPDATE's data,
        for a test to dispatch."""
        guild = self.guilds[guild_id]
        if channel_id is None:
            guild.voice.pop(user_id, None)
        else:
            guild.voice[user_id] = channel_id
        return {"guild_id": guild_id, "user_id": user_id, "channel_id": channel_id}

    def add_role(
        self, guild_id: str, name: str, *, permissions: int = 0, managed: bool = False
    ) -> str:
        """A role on top of the guild's others, as an integration's own role sits."""
        roles = self.guilds[guild_id].roles
        role_id = self.snowflake()
        roles[role_id] = {
            "id": role_id,
            "name": name,
            "position": max(r["position"] for r in roles.values()) + 1,
            "permissions": str(permissions),
            "managed": managed,
        }
        return role_id

    def give_bot_role(self, guild_id: str, application_id: str, role_id: str) -> None:
        self.guilds[guild_id].bot_roles.setdefault(application_id, []).append(role_id)

    def fail_next(
        self,
        status: int,
        *,
        path: str | None = None,
        global_: bool = False,
        retry_after: float = 1.0,
        times: int = 1,
        method: str | None = None,
    ) -> None:
        """Answer the next `times` requests (to `path` and with `method` only, when given) with
        `status`."""
        self.failures.append(ScriptedFailure(status, path, global_, retry_after, times, method))

    def application_of(self, token: str) -> FakeApplication | None:
        return next((a for a in self.applications.values() if a.token == token), None)

    def channel(self, channel_id: str) -> tuple[FakeGuild, dict[str, Any]] | None:
        for guild in self.guilds.values():
            if channel_id in guild.channels:
                return guild, guild.channels[channel_id]
        return None

    def take_failure(self, path: str, method: str = "GET") -> ScriptedFailure | None:
        for failure in self.failures:
            if failure.path not in (None, path) or failure.method not in (None, method):
                continue
            failure.times -= 1
            if failure.times <= 0:
                self.failures.remove(failure)
            return failure
        return None

    def spend(self, app_id: str, route: str, major: str) -> tuple[int, float]:
        """One request against a bucket: the requests left after it (-1 when none was left) and
        the seconds until the bucket resets."""
        now = self.clock()
        window = self._windows.get((app_id, route, major))
        if window is None or now - window.started >= self.bucket_window_s:
            window = self._windows[(app_id, route, major)] = _Window(now, 0)
        reset_after = max(0.0, self.bucket_window_s - (now - window.started))
        if window.used >= self.bucket_limit:
            return -1, reset_after
        window.used += 1
        return self.bucket_limit - window.used, reset_after

    def rest_app(self) -> Any:
        from .rest import rest_app  # starlette is the kit's optional extra

        return rest_app(self)

    def http_client(self) -> httpx.AsyncClient:
        """A client whose every request this fake answers, whatever the host."""
        return httpx.AsyncClient(transport=httpx.ASGITransport(app=self.rest_app()))
