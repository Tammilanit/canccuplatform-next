"""Test doubles: the fake Discord's gateway as the bot's transport, and Valkey's keys in memory."""

from __future__ import annotations

import httpx

import json
from collections.abc import Collection
from dataclasses import dataclass, field
from typing import Any

from lanstage_kit import AdminError
from lanstage_kit.testing import discord as fake_discord

from lanstage_bot.gateway import Connector, GatewayClosed


class _Adapted:
    """The fake's in-memory connection, raising the bot's own GatewayClosed."""

    def __init__(self, inner: fake_discord.MemoryTransport) -> None:
        self.inner = inner

    async def send(self, payload: dict[str, Any]) -> None:
        try:
            await self.inner.send(payload)
        except fake_discord.GatewayClosed as exc:
            raise GatewayClosed(exc.code) from exc

    async def recv(self) -> dict[str, Any]:
        try:
            return await self.inner.recv()
        except fake_discord.GatewayClosed as exc:
            raise GatewayClosed(exc.code) from exc

    async def close(self, code: int = 1000) -> None:
        await self.inner.close(code)


def connector(fake: fake_discord.FakeDiscord, dialled: list[str] | None = None) -> Connector:
    async def connect(url: str) -> _Adapted:
        if dialled is not None:
            dialled.append(url)
        return _Adapted(await fake.gateway.connect(url))

    return connect


@dataclass
class MemoryKeys:
    """The lease and status keys with Valkey's semantics, on a clock the test moves."""

    now_ms: int = 0
    values: dict[str, tuple[str, int]] = field(default_factory=dict)

    def _live(self, key: str) -> str | None:
        found = self.values.get(key)
        if found is None or found[1] <= self.now_ms:
            self.values.pop(key, None)
            return None
        return found[0]

    async def acquire(self, key: str, holder: str, ttl_ms: int) -> bool:
        if self._live(key) is not None:
            return False
        self.values[key] = (holder, self.now_ms + ttl_ms)
        return True

    async def renew(self, key: str, holder: str, ttl_ms: int) -> bool:
        if self._live(key) != holder:
            return False
        self.values[key] = (holder, self.now_ms + ttl_ms)
        return True

    async def release(self, key: str, holder: str) -> None:
        if self._live(key) == holder:
            del self.values[key]

    async def put(self, key: str, value: str, ttl_ms: int) -> None:
        self.values[key] = (value, self.now_ms + ttl_ms)

    async def get(self, key: str) -> str | None:
        return self._live(key)

    async def take(self, key: str) -> str | None:
        value = self._live(key)
        self.values.pop(key, None)
        return value

    async def hash_write(
        self, key: str, values: dict[str, str], gone: Collection[str], ttl_ms: int
    ) -> None:
        found = json.loads(self._live(key) or "{}")
        found = {k: v for k, v in {**found, **values}.items() if k not in gone or k in values}
        if found:
            self.values[key] = (json.dumps(found), self.now_ms + ttl_ms)
        else:  # as Valkey: a hash with no field left is no key
            self.values.pop(key, None)

    async def hash_read(self, key: str) -> dict[str, str]:
        found: dict[str, str] = json.loads(self._live(key) or "{}")
        return found

    async def delete(self, *keys: str) -> None:
        for key in keys:
            self.values.pop(key, None)

    async def incr(self, key: str, ttl_ms: int) -> int:
        found = self.values.get(key) if self._live(key) is not None else None
        count = 1 if found is None else int(found[0]) + 1
        self.values[key] = (str(count), self.now_ms + ttl_ms if found is None else found[1])
        return count


@dataclass
class FakeAudit:
    entries: list[dict[str, Any]] = field(default_factory=list)

    async def append(
        self,
        tenant_id: str | None,
        actor_user_id: str | None,
        action: str,
        target: dict[str, str],
        changes: dict[str, object] | None = None,
        reason: str | None = None,
    ) -> None:
        self.entries.append(
            {
                "tenant_id": tenant_id,
                "actor_user_id": actor_user_id,
                "action": action,
                "target": target,
                "changes": changes or {},
                "reason": reason,
            }
        )


@dataclass
class FakeUsers:
    """The users seam: a user's Discord id, or None as while #150 does not serve it; and the user
    of a Discord account (#1733), raising while the tenants module is `down`."""

    discord_ids: dict[str, str] = field(default_factory=dict)
    down: bool = False
    asked: list[str] = field(default_factory=list)

    async def discord_id(self, user_id: str) -> str | None:
        return self.discord_ids.get(user_id)

    async def by_discord(self, discord_user_id: str) -> str | None:
        self.asked.append(discord_user_id)
        if self.down:
            raise httpx.ConnectError("tenants does not answer")
        return next((u for u, d in self.discord_ids.items() if d == discord_user_id), None)


@dataclass
class FakeSeries:
    """The series seam: the events whose admin the caller is, in this event's series."""

    admin_of: set[str] = field(default_factory=set)

    async def admin_of_both(self, host: str, cookie: str | None, source: str, target: str) -> bool:
        return {source, target} <= self.admin_of


@dataclass
class FakeSettings:
    """The kit's SettingsClient for one event: `write` keeps what it set, as admin would, and
    `conflicts` answers that many writes 409 `version_conflict` first."""

    values: dict[str, Any] = field(default_factory=dict)
    down: bool = False
    conflicts: int = 0
    writes: list[tuple[dict[str, Any], str]] = field(default_factory=list)
    loads: int = 0

    async def ensure(self) -> None:
        if self.down:
            raise RuntimeError("admin is not answering")

    async def load(self, tenant: str | None = None) -> None:
        self.loads += 1

    def get(self, key: str, default: Any = None) -> Any:
        return self.values.get(key, default)

    async def write(self, values: dict[str, Any], *, actor_user_id: str) -> None:
        if self.conflicts:
            self.conflicts -= 1
            raise AdminError("stale", status=409, code="version_conflict")
        self.writes.append((dict(values), actor_user_id))
        self.values.update(values)
