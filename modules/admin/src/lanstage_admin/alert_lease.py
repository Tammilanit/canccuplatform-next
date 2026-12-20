"""One alert engine at a time (E15), by a Valkey lease on the bot's pattern (lanstage_bot.lease):
taken with SET NX PX, renewed and released only by its holder, checked and changed in one step on
the server, so a lease that ran out and was taken by another container is never extended or
deleted by the old one. A holder that dies lets the lease run out; another container takes it
within one more round."""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from collections.abc import Awaitable, Callable
from typing import Protocol

import valkey.asyncio as valkey

log = logging.getLogger("lanstage.admin")
KEY = "admin:alerts:lease"
TTL_MS = 30_000
EVERY_S = 10
STORAGE_EVERY_S = 300
SWEEP_EVERY_S = 3600

_RENEW = """
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('PEXPIRE', KEYS[1], ARGV[2])
end
return 0
"""
_RELEASE = """
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
"""


class Lease(Protocol):
    async def hold(self) -> bool:
        """Take the lease, or keep it; False while another container holds it."""
        ...

    async def release(self) -> None: ...


class ValkeyLease:
    def __init__(self, client: valkey.Valkey, holder: str | None = None) -> None:
        self.client = client
        self.holder = holder or uuid.uuid4().hex
        self.held = False

    @classmethod
    def from_url(cls, url: str) -> ValkeyLease:
        return cls(valkey.Valkey.from_url(url, decode_responses=True))

    async def hold(self) -> bool:
        if self.held:
            renewed = await self.client.eval(_RENEW, 1, KEY, self.holder, str(TTL_MS))  # type: ignore[misc]
            self.held = bool(renewed)
        if not self.held:
            self.held = bool(await self.client.set(KEY, self.holder, nx=True, px=TTL_MS))
        return self.held

    async def release(self) -> None:
        if self.held:
            await self.client.eval(_RELEASE, 1, KEY, self.holder)  # type: ignore[misc]
            self.held = False


async def run(
    lease: Lease,
    tick: Callable[[], Awaitable[None]],
    storage: Callable[[], Awaitable[None]],
    sweep: Callable[[], Awaitable[int]],
    *,
    clock: Callable[[], float] = time.monotonic,
) -> None:
    """Every 10 s while holding the lease: a tick; the storage read every 5 min; the sweep
    hourly."""
    last_storage = last_sweep = float("-inf")
    try:
        while True:
            try:
                if await lease.hold():
                    await tick()
                    if clock() - last_storage >= STORAGE_EVERY_S:
                        last_storage = clock()
                        await storage()
                    if clock() - last_sweep >= SWEEP_EVERY_S:
                        last_sweep = clock()
                        await sweep()
            except Exception:
                log.exception("alert engine round failed")
            await asyncio.sleep(EVERY_S)
    finally:
        await lease.release()
