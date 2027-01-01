"""The guild's slash commands (contracts/bot.md, Slash commands per guild): exactly the commands
whose flags are on for the event, written per guild in one bulk overwrite, and none for an
archived event. A set is written only when its hash differs from the one last written to that
guild (O4 of the step 6 plan), so a deploy or a flag change that leaves a guild's set as it was
costs nothing of Discord's daily limit on command writes. The framework (interactions.py) answers
them; #122 adds the event's own commands here. `/finals` also needs the Finals tab's `/finals`
switch, the setting `finals_command` (#1722 on #1729's): one bot at a time answers it in a server,
so the legacy bot answers until the crew switches."""

from __future__ import annotations

import hashlib
import json
import logging
import secrets
from typing import Any

from lanstage_kit.access import TenantContext

from . import enabled, store
from .announce import ANNOUNCE
from .deps import Deps
from .discord_api import DiscordRefused
from .doors import FOOD, HUB, NOW, PRIVACY
from .finals_command import FINALS
from .finals_settings import command as switched_on
from .framework import Command
from .photos import REMOVE, SEND
from .platform_command import PLATFORM
from .ticker import TICKER_COMMAND
from .tournament_command import TOURNAMENT

log = logging.getLogger("lanstage_bot.commands")

CLAIM_TTL_MS = 5 * 60 * 1000
"""Long enough for one write through a busy queue; a claimant that died frees it by then."""

COMMANDS: tuple[Command, ...] = (
    FOOD,
    NOW,
    HUB,
    PRIVACY,
    ANNOUNCE,
    TICKER_COMMAND,
    SEND,
    REMOVE,
    TOURNAMENT,
    PLATFORM,
    FINALS,
)
"""The platform's commands, each under its feature flag or always on (contracts/bot.md,
Commands)."""


def _flagged(d: Deps, ctx: TenantContext) -> list[Command]:
    if not enabled.serving(ctx):  # archived, or the bot switched off there (#745)
        return []
    return [c for c in d.commands if c.flag is None or ctx["flags"].get(c.flag, False)]


def wanted(d: Deps, ctx: TenantContext, finals: bool = False) -> list[dict[str, Any]]:
    """`finals`: `/finals`' switch is on for the event (finals_switch)."""
    return [c.payload() for c in _flagged(d, ctx) if finals or c.name != FINALS.name]


async def finals_switch(d: Deps, ctx: TenantContext) -> bool | None:
    """`/finals` in the server: its flag on, the mini tourney connected and the Finals tab's
    switch on. None while admin's settings do not answer, so the switch cannot be known; only
    asked where the flag wants `/finals`, so admin away holds no other event's commands."""
    if all(c.name != FINALS.name for c in _flagged(d, ctx)):
        return False
    async with d.db.tenant(ctx["tenant_id"]) as conn:
        if await conn.fetchval("SELECT 1 FROM bot_finals_connections") is None:
            return False
    return await switched_on(d, ctx["tenant_id"])


def digest(commands: list[dict[str, Any]]) -> str:
    return hashlib.sha256(json.dumps(commands, sort_keys=True).encode()).hexdigest()


def _error_code(status: int) -> str:
    if status == 429:
        return "rate_limited"
    if status in (401, 403):
        return "missing_access"  # the scope `applications.commands` or the bot is gone
    return "discord_unavailable"


async def register(d: Deps, ctx: TenantContext, *, force: bool = False) -> None:
    """Write the event's set to its guild and record the outcome on the binding. A failure stays
    on this guild's binding (`failed` with its code) and never stops another guild's."""
    tenant = ctx["tenant_id"]
    async with d.db.tenant(tenant) as conn:
        bound = await conn.fetchrow(
            "SELECT guild_id, application_id, commands_status, commands_hash FROM bot_bindings"
        )
        if bound is None:
            return
        token = await store.bot_token(d.shared, d.secrets, conn, tenant, bound["application_id"])
    finals = await finals_switch(d, ctx)
    commands = wanted(d, ctx, finals is True)
    written = digest(commands)
    path = f"/applications/{bound['application_id']}/guilds/{bound['guild_id']}/commands"
    error: str | None = None
    claimed = False
    # `force`: the admin's sync, for a guild whose commands someone removed by hand.
    unchanged = (
        not force and bound["commands_hash"] == written and bound["commands_status"] != "failed"
    )
    # Containers that start together (register_all) all read the old hash: one claims this set
    # for the guild and writes it; the others leave it to that one. The claim is held only until
    # the outcome is recorded: a set that comes back after another one must be written again.
    claim = f"bot:commands:{bound['guild_id']}:{written}"
    # Held as this call: a write that outlives the claim must not free the next claimer's.
    holder = secrets.token_hex(8)
    try:
        if token is None:
            error = "token_invalid"
        elif finals is None:  # never a guess at /finals: the set stays as it was until a retry
            error = "internal_error"
        elif not unchanged:
            if not force:
                if not await d.keys.acquire(claim, holder, CLAIM_TTL_MS):
                    return
                claimed = True
                # The claimer before us may have written this very set since we read the hash.
                async with d.db.tenant(tenant) as conn:
                    now = await conn.fetchrow(
                        "SELECT commands_hash, commands_status FROM bot_bindings"
                    )
                if (
                    now is not None
                    and now["commands_hash"] == written
                    and now["commands_status"] != "failed"
                ):
                    return
            try:
                response = await d.discord.as_bot(token, "PUT", path, commands)
                if response.status_code >= 300:
                    error = _error_code(response.status_code)
            except DiscordRefused as refused:
                error = refused.code
        status = "failed" if error else ("registered" if enabled.serving(ctx) else "removed")
        if error:
            log.warning("registering the commands of guild %s failed: %s", bound["guild_id"], error)
        async with d.db.tenant(tenant) as conn:
            # A failed write forgets the hash, so the next one writes again whatever the set.
            await conn.execute(
                "UPDATE bot_bindings SET commands_status = $1, commands_error_code = $2,"
                " commands_flags_version = CASE WHEN $2::text IS NULL THEN $3"
                "   ELSE commands_flags_version END,"
                " commands_registered_at = CASE WHEN $2::text IS NULL AND NOT $6 THEN $4"
                "   ELSE commands_registered_at END,"
                " commands_hash = CASE WHEN $2::text IS NULL THEN $7 END"
                " WHERE guild_id = $5",
                status,
                error,
                ctx["flags_version"],
                d.now(),
                bound["guild_id"],
                unchanged,
                written,
            )
    finally:
        if claimed:
            await d.keys.release(claim, holder)


async def mark_failed(d: Deps, tenant: str, code: str) -> None:
    """A registration that broke before it could record its outcome: never `pending` for good."""
    async with d.db.tenant(tenant) as conn:
        await conn.execute(
            "UPDATE bot_bindings SET commands_status = 'failed', commands_error_code = $1,"
            " commands_hash = NULL",
            code,
        )


async def register_all(d: Deps) -> None:
    """Every bound guild's set, at start: a version that changes the commands reaches the guilds
    bound before it. The hash keeps an unchanged set from being written again, so a restart costs
    nothing of Discord's daily limit, and the claim keeps containers starting together from
    writing a new set more than once."""
    async with d.db.platform() as conn:
        rows = await conn.fetch("SELECT DISTINCT tenant_id FROM bot_guild_routes")
    for row in rows:
        try:
            ctx = await d.tenants.by_id(row["tenant_id"])
            if ctx is not None:
                await register(d, ctx)
        except Exception:
            log.exception("registering the commands of event %s failed", row["tenant_id"])
