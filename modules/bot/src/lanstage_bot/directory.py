"""Guild routes and events' contexts as every router of the container reads them (router.py),
and the platform binding's guild (#1303)."""

from __future__ import annotations

import time
from collections.abc import Callable

from lanstage_kit.access import TenantContext

from .deps import Deps

FRESH_S = 10.0
"""How long a route or an event's flags are read from memory; the pool's tick is as long."""


async def photos_channel(d: Deps, tenant: str) -> str | None:
    async with d.db.tenant(tenant) as conn:
        found = await conn.fetchval("SELECT target_id FROM bot_purposes WHERE purpose = 'photos'")
    return None if found is None else str(found)


class Directory:
    """Guild routes and events' contexts as every router of the container reads them, kept for
    `FRESH_S`, so a presence storm does not ask Postgres or the tenants module per message."""

    def __init__(self, d: Deps, clock: Callable[[], float] = time.monotonic) -> None:
        self._d = d
        self._clock = clock
        self._routes: dict[str, tuple[str, str]] = {}
        self._routes_at = -FRESH_S
        self._contexts: dict[str, tuple[float, TenantContext | None]] = {}
        self._platform: str | None = None
        self._platform_at = -FRESH_S
        self._photos: dict[str, tuple[float, str | None]] = {}

    async def route(self, guild_id: str, *, fresh: bool = False) -> tuple[str, str] | None:
        """(tenant, application) of a bound guild."""
        if fresh:
            async with self._d.db.platform() as conn:
                row = await conn.fetchrow(
                    "SELECT tenant_id, application_id FROM bot_guild_routes WHERE guild_id = $1",
                    guild_id,
                )
            return None if row is None else (row["tenant_id"], row["application_id"])
        if self._clock() - self._routes_at >= FRESH_S:
            async with self._d.db.platform() as conn:
                rows = await conn.fetch(
                    "SELECT guild_id, tenant_id, application_id FROM bot_guild_routes"
                )
            self._routes = {r["guild_id"]: (r["tenant_id"], r["application_id"]) for r in rows}
            self._routes_at = self._clock()
        return self._routes.get(guild_id)

    async def own_event(self, application_id: str) -> str | None:
        async with self._d.db.platform() as conn:
            found = await conn.fetchval(
                "SELECT tenant_id FROM bot_application_routes WHERE application_id = $1",
                application_id,
            )
        return None if found is None else str(found)

    async def guilds_of(self, application_id: str) -> dict[str, str]:
        """Event → its guild, for every guild bound for the application, read now."""
        async with self._d.db.platform() as conn:
            rows = await conn.fetch(
                "SELECT tenant_id, guild_id FROM bot_guild_routes WHERE application_id = $1",
                application_id,
            )
        return {r["tenant_id"]: r["guild_id"] for r in rows}

    async def context(self, tenant: str, *, fresh: bool = False) -> TenantContext | None:
        hit = self._contexts.get(tenant)
        if not fresh and hit is not None and self._clock() - hit[0] < FRESH_S:
            return hit[1]
        ctx: TenantContext | None = await self._d.tenants.by_id(tenant)
        self._contexts[tenant] = (self._clock(), ctx)
        return ctx

    async def platform_guild(self) -> str | None:
        """The platform binding's guild (#1303, O6): the shared bot stays there and answers
        `/platform` there; read with the routes, as fresh."""
        if self._clock() - self._platform_at >= FRESH_S:
            async with self._d.db.platform() as conn:
                self._platform = await conn.fetchval("SELECT guild_id FROM bot_platform_binding")
            self._platform_at = self._clock()
        return self._platform

    async def photos_channel(self, tenant: str) -> str | None:
        """The `photos` purpose's channel (photo_reactions.py): every reaction in every channel
        of a bound guild asks, so a busy chat would otherwise cost a tenant query per reaction."""
        hit = self._photos.get(tenant)
        if hit is not None and self._clock() - hit[0] < FRESH_S:
            return hit[1]
        found = await photos_channel(self._d, tenant)
        self._photos[tenant] = (self._clock(), found)
        return found

    def forget(self, tenant: str | None = None) -> None:
        """A tenants event changed an event's status or flags, its purposes changed, or a
        binding changed here."""
        if tenant is None:
            self._contexts.clear()
            self._photos.clear()
        else:
            self._contexts.pop(tenant, None)
            self._photos.pop(tenant, None)
        self._routes_at = self._platform_at = -FRESH_S
