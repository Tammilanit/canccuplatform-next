"""The Finals teams' voice rooms (#1731; contracts/bot.md, Finals voice): one room per team of
the season being played, "Finals · Team 3", in the `finals_voice` category, made and removed by
the bot itself once a minute from what the reader last saw. Nobody is moved.

Only the container holding the event's client does it, under match_voice's per-event lock, on
match_rooms' machinery: a room is recorded before Discord is asked, a retry finds the room an
earlier try made, and a room the crew made by hand is never taken.

- **Made** while the `/finals` switch is on, the purpose is bound and the season is `active`:
  so also when the reader learns of the draw late, and never for a season that is over. A room
  deleted by hand is forgotten and made again while its team plays.
- **Removed** once its team can play no more (finals_rooms.playing), or its season is over or
  no longer the one read, and it has been empty for 5 minutes; whatever the switch says, as a
  release goes with the tournament off. Its own backstop, not the tournament's 3 h 15 min: 24
  hours after the season's last news, even with people in it, and no room of that season is
  made again until newer news. An undone result makes the team play again, and its room is
  made again; a room kept again waits its 5 minutes empty afresh.

When a room was first seen empty is kept in memory: a handover waits 5 minutes more."""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta
from typing import Any

from lanstage_kit import Event

from . import finals_rooms, match_rooms, speech
from .deps import Deps
from .finals_settings import command, on
from .match_rooms import FINALS_RUN, Job
from .rest import RestError
from .room_watch import RoomWatch

log = logging.getLogger("lanstage_bot.finals_voice")

EMPTY_FOR = timedelta(minutes=5)
BACKSTOP = timedelta(hours=24)
"""After the season's last news: a mini tourney can last days, so not the tournament's."""
CATEGORY_MAX = 50
"""Discord's most channels in one category."""
CATEGORY = 4
TICK_S = 60.0


class FinalsVoice:
    def __init__(self, d: Deps, watch: RoomWatch, lock: Callable[[str], asyncio.Lock]) -> None:
        self._d = d
        self._watch = watch
        self._lock = lock
        self._empty: dict[tuple[str, str], datetime] = {}
        """(event, channel id) → when the room was first seen empty while it was to go."""

    async def tick(self, application_id: str) -> None:
        """Every event the application's client serves from this container."""
        client = self._d.held(application_id)
        if client is None or client.status["status"] != "ready":
            return
        async with self._d.db.platform() as conn:
            rows = await conn.fetch(
                "SELECT tenant_id, guild_id FROM bot_guild_routes WHERE application_id = $1",
                application_id,
            )
        for row in rows:
            try:
                await self.event(row["tenant_id"], str(row["guild_id"]), client.rest)
            except RestError as exc:
                # No permission, say: the setup check names the fix; tried again next minute.
                log.warning("the Finals rooms of %s: Discord refused: %s", row["tenant_id"], exc)
            except Exception:
                log.exception("the Finals rooms of %s failed", row["tenant_id"])

    async def event(self, tenant: str, guild: str, rest: Any) -> None:
        ctx = await self._d.tenants.by_id(tenant)
        if ctx is None:
            return
        switch = await command(self._d, tenant)
        if switch is None:
            return  # admin away: whether rooms are wanted cannot be known, so none go either
        async with self._lock(tenant):
            v, last_news = await self._seen(tenant)
            held = await self._held(tenant)
            wanted = finals_rooms.playing(v) if on(ctx) and switch else []
            async with self._d.db.tenant(tenant) as conn:
                category = await conn.fetchval(
                    "SELECT target_id FROM bot_purposes WHERE purpose = $1", finals_rooms.PURPOSE
                )
            if not held and (not wanted or category is None):
                return  # nothing to make, nothing to remove: no call to Discord
            channels = await rest.request("GET", f"/guilds/{guild}/channels", tenant=tenant)
            there = {str(c["id"]): c for c in channels}
            held = await self._by_hand(tenant, held, there)
            sid = None if v is None else v["season"]["id"]
            keep = {finals_rooms.key_of(t["id"]) for t in wanted}
            await self._remove(tenant, rest, held, sid, keep, last_news)
            # The backstop ended this season's rooms: making them again would undo it each
            # minute while the stored view still says `active`. Newer news brings them back.
            ended = last_news is not None and self._d.now() - last_news >= BACKSTOP
            if wanted and sid is not None and category is not None and not ended:
                await self._make(ctx, guild, rest, sid, wanted, there, str(category))

    async def _seen(self, tenant: str) -> tuple[dict[str, Any] | None, datetime | None]:
        """The reader's last view, and when its season's last news was told."""
        async with self._d.db.tenant(tenant) as conn:
            raw = await conn.fetchval("SELECT view FROM bot_finals_state")
            v = None if raw is None else json.loads(raw)
            last = None
            if v is not None:
                last = await conn.fetchval(
                    "SELECT max(told_at) FROM bot_finals_told WHERE news_key LIKE $1",
                    f"s{v['season']['id']}:%",
                )
        return v, last

    async def _held(self, tenant: str) -> list[dict[str, Any]]:
        async with self._d.db.tenant(tenant) as conn:
            rows = await conn.fetch(
                "SELECT run_id, room_key, channel_id, made_at FROM bot_match_rooms"
                " WHERE starts_with(run_id, $1)",
                FINALS_RUN,
            )
        return [dict(r) for r in rows]

    async def _by_hand(
        self, tenant: str, held: list[dict[str, Any]], there: dict[str, Any]
    ) -> list[dict[str, Any]]:
        """Rooms someone deleted in Discord are forgotten: made again while their team plays."""
        gone = [r for r in held if r["channel_id"] is not None and r["channel_id"] not in there]
        if not gone:
            return held
        async with self._d.db.tenant(tenant) as conn:
            for r in gone:
                await conn.execute(
                    "DELETE FROM bot_match_rooms WHERE run_id = $1 AND room_key = $2",
                    r["run_id"],
                    r["room_key"],
                )
        await self._watch.removed(tenant, [r["channel_id"] for r in gone])
        return [r for r in held if r not in gone]

    async def _remove(
        self,
        tenant: str,
        rest: Any,
        held: list[dict[str, Any]],
        sid: str | None,
        keep: set[str],
        last_news: datetime | None,
    ) -> None:
        now = self._d.now()
        current = None if sid is None else finals_rooms.run_of(sid)
        for run in sorted({r["run_id"] for r in held}):
            rows = [r for r in held if r["run_id"] == run]
            news = last_news if run == current and last_news is not None else None
            since = news or max(r["made_at"] for r in rows)
            if now - since >= BACKSTOP:
                await self._gone(tenant, rest, run, None)
                continue
            going = [
                r["channel_id"]
                for r in rows
                if r["channel_id"] is not None and (run != current or r["room_key"] not in keep)
            ]
            for r in rows:
                if r["channel_id"] not in going:
                    # Kept again (an undone result, the switch back on): its 5 minutes restart.
                    self._empty.pop((tenant, r["channel_id"]), None)
            empty = [c for c in going if await self._empty_long(tenant, c, now)]
            if empty:
                await self._gone(tenant, rest, run, empty)
            stored = [r for r in rows if r["channel_id"] is not None]
            if run != current and len(empty) == len(stored):
                await self._gone(tenant, rest, run, None)  # what an earlier try left pending

    async def _empty_long(self, tenant: str, channel: str, now: datetime) -> bool:
        if await self._watch.members(tenant, channel):
            self._empty.pop((tenant, channel), None)
            return False
        return now - self._empty.setdefault((tenant, channel), now) >= EMPTY_FOR

    async def _gone(self, tenant: str, rest: Any, run: str, channels: list[str] | None) -> None:
        gone = await match_rooms.remove(
            self._d, tenant, rest, run, channels, purpose=finals_rooms.PURPOSE
        )
        for c in gone:
            self._empty.pop((tenant, c), None)
        await self._watch.removed(tenant, gone)

    async def _make(
        self,
        ctx: Any,
        guild: str,
        rest: Any,
        sid: str,
        wanted: list[dict[str, Any]],
        there: dict[str, Any],
        category: str,
    ) -> None:
        tenant = ctx["tenant_id"]
        if there.get(category, {}).get("type") != CATEGORY:
            log.warning("Finals rooms of %s not made: the finals_voice category is gone", tenant)
            return
        run = finals_rooms.run_of(sid)
        have = await match_rooms.rooms_of(self._d, tenant, run)
        lang = await speech.event(self._d, tenant)
        rooms = [
            {
                "room_key": finals_rooms.key_of(t["id"]),
                "name": finals_rooms.room_name(t, lang),
                "team_id": t["id"],
            }
            for t in wanted
        ]
        # Discord's 50 channels a category: the rooms that do not fit wait for room there.
        inside = sum(1 for c in there.values() if str(c.get("parent_id")) == category)
        room_left = max(0, CATEGORY_MAX - inside)
        new = [r for r in rooms if r["room_key"] not in have]
        if len(new) > room_left:
            log.warning("%s Finals rooms of %s wait: the category is full", len(new), tenant)
            rooms = [r for r in rooms if r["room_key"] in have] + new[:room_left]
        event = Event("finals-voice", "finals.voice", 1, self._d.now().isoformat(), "bot", {})
        job = Job(self._d, event, tenant, ctx, guild, rest, run=run)

        async def made(key: str, row: dict[str, Any]) -> None:
            await self._watch.made(tenant, [row["channel_id"]])

        await match_rooms.make(job, rooms, made, purpose=finals_rooms.PURPOSE)

    async def run(
        self, application_id: str, sleep: Callable[[float], Awaitable[None]] = asyncio.sleep
    ) -> None:
        """Once a minute, while the client lives in this container."""
        while True:
            await sleep(TICK_S)
            try:
                await self.tick(application_id)
            except Exception:
                log.exception("the Finals rooms of application %s failed", application_id)
