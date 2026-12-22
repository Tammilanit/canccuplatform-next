"""The platform guild's one command, `/platform` (#1303, #1417; contracts/bot.md, The platform
guild), written to Discord after the binding commits: a change of the binding records the write
it owes in `bot_platform_commands` in its own transaction, tries it at once, and the shared
client's sender (alert_sender.py) sweeps what is left once a minute until Discord takes it. A
write is idempotent (the guild's whole command list), so trying one twice does no harm. A
removal is dropped unwritten once an event holds the guild on the shared bot: its commands are on
the same path now, and an empty list would wipe them."""

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Any

from .bind import guild_lock
from .deps import Deps
from .discord_api import DiscordRefused

log = logging.getLogger("lanstage_bot.platform_commands")
COMMAND = {
    "name": "platform",
    "type": 1,
    "description": "The platform's stack (superadmins)",
    "options": [{"type": 1, "name": "status", "description": "The stack now (only you see it)"}],
}
SWEEP = timedelta(minutes=1)
GONE = (403, 404)
"""Missing Access or Unknown Guild: the shared bot is out of the guild, which then has no command
of the bot's left to take off."""


async def owe(conn: Any, guild: str, wanted: bool, now: Any) -> None:
    """Record, inside the binding's transaction, that `guild` must get (or lose) the command."""
    await conn.execute(
        "INSERT INTO bot_platform_commands (guild_id, wanted, since) VALUES ($1, $2, $3)"
        " ON CONFLICT (guild_id) DO UPDATE SET wanted = EXCLUDED.wanted, since = EXCLUDED.since",
        guild,
        wanted,
        now,
    )


async def _write(d: Deps, guild: str, wanted: bool) -> bool:
    assert d.shared is not None
    path = f"/applications/{d.shared.application_id}/guilds/{guild}/commands"
    try:
        answer = await d.discord.as_bot(d.shared.token, "PUT", path, [COMMAND] if wanted else [])
    except DiscordRefused:
        return False
    return answer.status_code < 300 or (not wanted and answer.status_code in GONE)


async def settle(d: Deps, guild: str) -> bool:
    """Write what `guild` is owed, if anything; whether it is settled now."""
    assert d.shared is not None
    async with d.db.platform() as conn:
        # The lock an event's bind takes (bind.py), held over the write: a bind lands before the
        # check below or after the write, never between them.
        await conn.execute("SELECT pg_advisory_xact_lock(hashtext($1))", guild_lock(guild))
        row = await conn.fetchrow(
            "SELECT wanted, since FROM bot_platform_commands WHERE guild_id = $1", guild
        )
        if row is None:
            return True
        taken = not row["wanted"] and await conn.fetchval(
            "SELECT 1 FROM bot_guild_routes WHERE guild_id = $1 AND application_id = $2",
            guild,
            d.shared.application_id,
        )
        if not taken and not await _write(d, guild, row["wanted"]):
            log.warning("writing /platform in guild %s failed; the sweep tries again", guild)
            return False
        # Only the write just made: a change of the binding meanwhile stays owed.
        await conn.execute(
            "DELETE FROM bot_platform_commands WHERE guild_id = $1 AND since = $2",
            guild,
            row["since"],
        )
    return True


async def settle_now(d: Deps, guild: str) -> bool:
    """`settle` for a request whose binding has committed: a failure is logged, not raised, as
    the row stays owed and the sweep writes it."""
    try:
        return await settle(d, guild)
    except Exception:
        log.warning(
            "writing /platform in guild %s broke; the sweep tries again", guild, exc_info=True
        )
        return False


async def sweep(d: Deps) -> None:
    if d.shared is None:
        return
    async with d.db.platform() as conn:
        guilds = [
            r["guild_id"] for r in await conn.fetch("SELECT guild_id FROM bot_platform_commands")
        ]
    for guild in guilds:
        await settle(d, guild)
