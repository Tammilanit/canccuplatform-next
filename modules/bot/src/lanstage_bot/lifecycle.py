"""What the bot does on the tenants module's events (contracts/bot.md, Archived events; Deleted
events and users; Slash commands per guild). Events come at least once and to every container,
so each handler is idempotent: a second run finds nothing left to do. The Discord side (the
commands' PUT, a rename, leaving the guild) runs only in the container that claims the event
first: run everywhere, it would race on `commands_status` and spend the rate limit N times.
Until #150 emits the deletion events they are handled as delivered (docs/plans/issue-121.md,
B11)."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from lanstage_kit import Event, is_tenant_id

from . import commands, store
from .deps import Deps
from .finals_settings import COMMAND
from .game_places import places_key
from .guild import check_key, ended_key, leave
from .live import live_keys
from .look import set_nickname
from .router import Directory

log = logging.getLogger("lanstage_bot.lifecycle")

ONCE_TTL_MS = 24 * 3600 * 1000
"""Longer than any redelivery of one event takes."""


@asynccontextmanager
async def first(d: Deps, event: Event) -> AsyncIterator[bool]:
    """Whether this container claimed the event's Discord side (`bot:once:<event id>`). Work that
    raises under the claim gives it back, so the bus's retry (here or in another container) runs
    it again instead of finding the claim of a run that failed."""
    key = f"bot:once:{event.id}"
    claimed = await d.keys.acquire(key, "claimed", ONCE_TTL_MS)
    try:
        yield claimed
    except BaseException:
        if claimed:
            await d.keys.release(key, "claimed")
        raise


async def tenant_deleted(d: Deps, tenant: str, *, discord: bool = True) -> None:
    """The event's connection, binding, routes, secrets, counts, alert posts, Finals connection
    with what its reader saw and told, and live state go, and nothing is emitted: the event's
    streams go with it. Its own client closes on the pool's next tick, its route gone; the shared
    bot leaves the guild (`discord`: in this container)."""
    async with d.db.tenant(tenant) as conn:
        bound = await conn.fetchrow("SELECT guild_id, application_id FROM bot_bindings")
        token = None
        if bound is not None:
            app_id = bound["application_id"]
            token = await store.bot_token(d.shared, d.secrets, conn, tenant, app_id)
        for table in (
            "bot_bindings",
            "bot_purposes",
            "bot_posts",
            "bot_match_rooms",
            "bot_connections",
            "bot_provider_secrets",
            "bot_outbox",
            "bot_counts_minute",
            "bot_counts_hour",
            "bot_activity_hour",
            "bot_alert_posts",
            "bot_finals_connections",
            "bot_finals_state",
            "bot_finals_told",
            "bot_finals_posts",
            "bot_finals_calls",
        ):
            await conn.execute(f"DELETE FROM {table}")
        for table in (
            "bot_guild_routes",
            "bot_application_routes",
            "bot_outbox_tenants",
            "bot_finals_routes",
        ):
            await conn.execute(f"DELETE FROM {table} WHERE tenant_id = $1", tenant)
    checked = [] if bound is None else [check_key(tenant, bound["guild_id"])]
    await d.keys.delete(*live_keys(tenant), ended_key(tenant), places_key(tenant), *checked)
    if discord and bound is not None and token is not None:
        await leave(d, token, bound["application_id"], bound["guild_id"])


async def user_deleted(d: Deps, user_id: str) -> None:
    """The user leaves `bound_by` and `updated_by` in every event. Only an own connection or a
    binding names a user, and each of those has a route, so the routes list every such event."""
    async with d.db.platform() as conn:
        rows = await conn.fetch(
            "SELECT tenant_id FROM bot_guild_routes UNION SELECT tenant_id FROM"
            " bot_application_routes"
        )
    for row in rows:
        async with d.db.tenant(row["tenant_id"]) as conn:
            await conn.execute(
                "UPDATE bot_bindings SET bound_by = NULL WHERE bound_by = $1", user_id
            )
            await conn.execute(
                "UPDATE bot_connections SET updated_by = NULL WHERE updated_by = $1", user_id
            )


async def on_platform(d: Deps, event: Event) -> None:
    """The tenants module's platform events: a deleted event or user."""
    value = event.data.get("tenant_id") or event.data.get("user_id")
    if not isinstance(value, str):
        return
    if event.type == "tenants.tenant.deleted" and is_tenant_id(value):
        async with first(d, event) as claimed:
            await tenant_deleted(d, value, discord=claimed)
    elif event.type == "tenants.user.deleted":
        await user_deleted(d, value)


async def on_bot(directory: Directory, event: Event) -> None:
    """The bot's own events, as every container reads them: a purpose picked, moved or cleared
    reaches the kept #photos channel at once, whichever container made the change."""
    if event.tenant is not None and event.type == "bot.purposes.changed":
        directory.forget(event.tenant)


async def on_tenant(d: Deps, directory: Directory, event: Event) -> None:
    """An event's own tenants events: a status or flags change reaches the routers at once, and
    the guild's commands follow (an archived event's are removed); a new name renames the bot."""
    tenant = event.tenant
    if tenant is not None and event.type == "tenants.tenant.changed":
        if d.look is not None:
            d.look.forget(tenant)
        await renamed(d, tenant, event)
        return
    if tenant is None or event.type not in ("tenants.status.changed", "tenants.flags.changed"):
        return
    directory.forget(tenant)
    if event.type == "tenants.status.changed" and event.data.get("to") != "archived":
        return
    if event.type == "tenants.status.changed":
        # The live state is presence data: it goes at archiving; the counts stay
        # (contracts/bot.md, Counts). The client's feeds drop their copy at the next minute.
        await d.keys.delete(*live_keys(tenant))
    async with first(d, event) as claimed:
        if not claimed:
            return
        ctx = await d.tenants.by_id(tenant)
        if ctx is not None:
            await commands.register(d, ctx)


async def on_settings(d: Deps, event: Event) -> None:
    """`finals_command` changed in admin's Settings form (the Finals tab writes it too, and
    registers at once): `/finals` follows in the server. Run after the settings client took the
    change in; the hash makes the tab's second write of one set free."""
    keys = event.data.get("keys") or []
    if (
        event.type != "admin.settings.changed"
        or event.tenant is None
        or event.data.get("module") != "bot"
        or COMMAND not in keys
    ):
        return
    async with first(d, event) as claimed:
        if not claimed:
            return
        ctx = await d.tenants.by_id(event.tenant)
        if ctx is not None:
            await commands.register(d, ctx)


async def renamed(d: Deps, tenant: str, event: Event) -> None:
    if d.look is None:
        return
    changed = event.data.get("changed")
    if not isinstance(changed, list) or "name" not in changed:
        return
    async with first(d, event) as claimed:
        if not claimed:
            return
        ctx = await d.tenants.by_id(tenant)
        if ctx is not None:
            await set_nickname(d, ctx)
