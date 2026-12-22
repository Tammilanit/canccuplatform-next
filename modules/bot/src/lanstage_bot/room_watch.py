"""Who is in the bot's match rooms, and since when (#129; contracts/bot.md, Match voice): what a
roster's `dwell_seconds` are counted from. Only the rooms the bot made for runs
(`bot_match_rooms`) are watched, never anyone elsewhere in voice, so the tournament needs no
`bot.voice` feed: the router hands this the voice states while the tournament is on.

The container holding the event's client keeps it in memory, fed by its routers, and writes
each change through to Valkey (`bot:live:<tenant>:match_voice`, gone with the rest of the live
state), so a handover keeps everyone's join time; the gateway's snapshot after it says who is
still there. Discord ids and times only, never a name."""

from __future__ import annotations

import asyncio
from datetime import datetime
from typing import Any

from lanstage_kit import require_tenant

from .deps import Deps
from .live import LIVE_TTL_MS, MATCH_VOICE, live_key
from .presence_tracker import is_bot


class RoomWatch:
    def __init__(self, d: Deps) -> None:
        self._d = d
        self._rooms: dict[str, set[str]] = {}
        """Per event, the match rooms' channel ids."""
        self._in: dict[str, dict[str, tuple[str, str]]] = {}
        """Per event: Discord id → (the match room they are in, since when)."""
        self._loading = asyncio.Lock()

    async def _load(self, tenant: str) -> None:
        if tenant in self._rooms:
            return
        async with self._loading:
            if tenant in self._rooms:
                return
            async with self._d.db.tenant(tenant) as conn:
                rows = await conn.fetch(
                    "SELECT channel_id FROM bot_match_rooms WHERE channel_id IS NOT NULL"
                )
            kept = await self._d.keys.hash_read(live_key(tenant, MATCH_VOICE))
            self._in[tenant] = {
                uid: (channel, since)
                for uid, value in kept.items()
                for channel, _, since in [value.partition(" ")]
            }
            self._rooms[tenant] = {r["channel_id"] for r in rows}

    def forget(self) -> None:
        """Drops what is held for every event: called when the client closes, so the lease
        coming back reloads the rooms and join times another container changed meanwhile."""
        self._rooms.clear()
        self._in.clear()

    async def on(self, event: str, data: dict[str, Any]) -> None:
        """A router handler: runs inside the event's tenant."""
        tenant = require_tenant()
        await self._load(tenant)
        changes: dict[str, str | None] = {}
        if event == "VOICE_STATE_UPDATE" and data.get("user_id") is not None:
            member = data.get("member")
            bot = isinstance(member, dict) and is_bot(member)
            changes[str(data["user_id"])] = None if bot else data.get("channel_id")
        elif event == "GUILD_CREATE" and "voice_states" in data:
            # The snapshot is whole: whoever it leaves out has left voice.
            changes = dict.fromkeys(self._in[tenant])
            for s in data["voice_states"]:
                if s.get("user_id") is not None:
                    changes[str(s["user_id"])] = s.get("channel_id")
        await self._apply(tenant, changes)

    async def _apply(self, tenant: str, changes: dict[str, str | None]) -> None:
        rooms, inside = self._rooms[tenant], self._in[tenant]
        at = self._d.now().isoformat()
        put: dict[str, str] = {}
        gone: set[str] = set()
        for uid, channel in changes.items():
            before = inside.get(uid)
            if channel is not None and channel in rooms:
                if before is None or before[0] != channel:
                    inside[uid] = (channel, at)
                    put[uid] = f"{channel} {at}"
            elif before is not None:
                del inside[uid]
                gone.add(uid)
        if put or gone:
            await self._d.keys.hash_write(live_key(tenant, MATCH_VOICE), put, gone, LIVE_TTL_MS)

    async def made(self, tenant: str, channel_ids: list[str]) -> None:
        await self._load(tenant)
        self._rooms[tenant].update(channel_ids)

    async def removed(self, tenant: str, channel_ids: list[str]) -> None:
        await self._load(tenant)
        self._rooms[tenant].difference_update(channel_ids)
        inside = self._in[tenant]
        await self._apply(
            tenant, {uid: None for uid, (ch, _) in inside.items() if ch in channel_ids}
        )

    async def members(self, tenant: str, channel_id: str) -> list[tuple[str, int]]:
        """(Discord id, seconds in the room so far) of everyone in it now."""
        await self._load(tenant)
        now = self._d.now()
        out = []
        for uid, (channel, since) in self._in[tenant].items():
            if channel == channel_id:
                seconds = (now - datetime.fromisoformat(since)).total_seconds()
                out.append((uid, max(0, int(seconds))))
        return out
