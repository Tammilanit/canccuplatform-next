"""Each person's own look for organiser pages (#1600, migrations/015_look.sql): on admin's user
row, which holds the person until the tenants module has users of its own (#150), so one choice
holds at every event and in every session. A memory twin for the tests."""

from __future__ import annotations

from typing import Protocol

import asyncpg
from lanstage_kit import Bus, Event, KitError
from lanstage_kit.rights import LOOKS


class LookStore(Protocol):
    async def get(self, user_id: str) -> str | None:
        """Their look, None until they pick one."""

    async def set(self, user_id: str, look: str) -> bool:
        """False when there is no such user."""


class PgLookStore:
    def __init__(self, pool: asyncpg.Pool) -> None:
        self._pool = pool

    async def get(self, user_id: str) -> str | None:
        look = await self._pool.fetchval("SELECT look FROM admin_users WHERE id = $1", user_id)
        return look if look in LOOKS else None

    async def set(self, user_id: str, look: str) -> bool:
        done = await self._pool.execute(
            "UPDATE admin_users SET look = $2 WHERE id = $1", user_id, look
        )
        return bool(done.endswith(" 1"))


class MemoryLookStore:
    def __init__(self) -> None:
        self.looks: dict[str, str] = {}

    async def get(self, user_id: str) -> str | None:
        return self.looks.get(user_id)

    async def set(self, user_id: str, look: str) -> bool:
        self.looks[user_id] = look
        return True


class BadLook(KitError):
    status = 400
    code = "invalid_request"


async def set_look(looks: LookStore, bus: Bus, user_id: str, look: str) -> Event:
    """Keeps the person's look and emits admin.look.changed, on which every module's kit drops
    their cached sessions, so their next page, in any module, wears it."""
    if look not in LOOKS:
        raise BadLook("look must be device, dark, light or contrast")
    if not await looks.set(user_id, look):
        raise KitError("no such user", status=404, code="not_found")
    return await bus.publish(
        "admin.look.changed",
        {"user_id": user_id, "look": look},
        version=1,
        # The person's, at every event: like roles until the central sign-in (#52).
        platform=True,
    )
