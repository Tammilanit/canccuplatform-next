"""The matches module's Discord requests (#129; contracts/matches.md, The Discord work;
contracts/bot.md, Match voice): rooms made and released, moves and roster snapshots, each
answered on the bot's stream with `ref` = {module: "matches", id: <request id>}.

Only the container that holds the event's client does the work, through the client's queue for
the event, and only while the client is ready: nothing waits for the bot, so a down bot leaves
each step's manual path open (E3), and "ask the bot again" sends a request once more as a new
event. The same event delivered twice is done once (`lifecycle.first`). The tournament's flag
gates everything but a release and the backstop: rooms made stay removable when it goes off."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable
from typing import Any

from lanstage_kit import Event, KitError

from . import enabled, lifecycle, match_rooms
from .deps import Deps
from .match_moves import Mover
from .match_rooms import LOBBY, Job
from .room_watch import RoomWatch

log = logging.getLogger("lanstage_bot.match_voice")

FLAG = "tournament.enabled"
RELEASED = "matches.run.rooms_released"
TICK_S = 60.0


class MatchVoice:
    def __init__(self, d: Deps, watch: RoomWatch) -> None:
        self._d = d
        self._watch = watch
        self._mover = Mover(watch)
        self._locks: dict[str, asyncio.Lock] = {}
        """Per event, so a request and the backstop never work on one run's rooms at once."""
        self._handlers: dict[str, Callable[[Job, str], Awaitable[None]]] = {
            "matches.run.rooms_requested": self._rooms,
            "matches.run.moves_requested": self._moves,
            "matches.run.roster_requested": self._roster,
            RELEASED: self._release,
        }

    async def _client(self, tenant: str) -> tuple[str, str, Any] | None:
        """(guild, application, its client) when this container holds a ready client for the
        event's guild."""
        async with self._d.db.tenant(tenant) as conn:
            bound = await conn.fetchrow("SELECT guild_id, application_id FROM bot_bindings")
        client = None if bound is None else self._d.held(bound["application_id"])
        if bound is None or client is None:
            return None  # no guild, or another container holds the client and does it
        if client.status["status"] != "ready":
            log.info("a matches request of %s left: the client is %s", tenant, client.status)
            return None
        return bound["guild_id"], bound["application_id"], client

    async def on_matches(self, event: Event) -> None:
        """The matches events, on the event's stream, inside its tenant."""
        handler = self._handlers.get(event.type)
        if handler is None or event.tenant is None:
            return
        tenant = event.tenant
        ctx = await self._d.tenants.by_id(tenant)
        if ctx is None or ctx["status"] == "archived":
            return
        # A release still goes, the bot switched off too (#745): it ends rooms the bot made.
        if event.type != RELEASED and not (ctx["flags"].get(FLAG, False) and enabled.on(ctx)):
            return
        held = await self._client(tenant)
        if held is None:
            return
        guild, app_id, client = held
        job = Job(self._d, event, tenant, ctx, guild, client.rest)
        async with self.lock(tenant), lifecycle.first(self._d, event) as claimed:
            if claimed:
                await handler(job, app_id)

    def lock(self, tenant: str) -> asyncio.Lock:
        """The event's lock, shared with the Finals rooms (finals_voice.py): the same table."""
        return self._locks.setdefault(tenant, asyncio.Lock())

    async def _answer(self, job: Job, type: str, data: dict[str, Any]) -> None:
        ref = {"module": "matches", "id": str(job.data.get("request_id") or "")}
        async with self._d.db.tenant(job.tenant) as conn:
            body = {"ref": ref, **data}
            await self._d.outbox.add(conn, type, body, version=1, correlation_id=job.event.id)
        await self._d.outbox.flush(job.tenant)

    async def _rooms(self, job: Job, app_id: str) -> None:
        asked = [r for r in job.data.get("rooms") or [] if isinstance(r, dict)]

        async def made(key: str, row: dict[str, Any]) -> None:
            # Per room, as it is stored: see match_rooms.make. The lobby's line goes out with
            # its room, so a retry after a later room failed neither loses nor repeats it.
            await self._watch.made(job.tenant, [row["channel_id"]])
            if key == LOBBY:
                await match_rooms.ping_lobby(job, row["channel_id"], row["name"])

        done = await match_rooms.make(job, asked, made)
        if done is None:
            return  # no category: unanswered, so the crew's desk shows it and the manual path
        channels, _ = done
        await self._watch.made(job.tenant, [c["channel_id"] for c in channels])
        await self._answer(job, "bot.voice_channels.created", {"channels": channels})

    async def _moves(self, job: Job, app_id: str) -> None:
        rooms = await match_rooms.rooms_of(self._d, job.tenant, job.run_id)
        answer = await self._mover.moves(job, rooms)
        await self._answer(job, "bot.voice_members.moved", answer)

    async def _roster(self, job: Job, app_id: str) -> None:
        rooms = await match_rooms.rooms_of(self._d, job.tenant, job.run_id)
        answer = await self._mover.roster(job, rooms)
        await self._answer(job, "bot.voice_roster.captured", answer)

    async def _release(self, job: Job, app_id: str) -> None:
        asked = [str(c) for c in job.data.get("channel_ids") or [] if c is not None]
        gone = await match_rooms.remove(self._d, job.tenant, job.rest, job.run_id, asked)
        await self._watch.removed(job.tenant, gone)
        reason = "cancelled" if job.data.get("reason") == "cancelled" else "finished"
        await self._answer(
            job, "bot.voice_channels.removed", {"channel_ids": gone, "reason": reason}
        )

    async def release_runs(self, tenant: str, run_ids: list[str]) -> int:
        """The dev-only test-run cleanup (#1034, dev_cleanup.py): every room the runs still have
        goes, as a release does, under the event's lock and told on the bus (`reason`
        `cancelled`, `ref` naming the run, as the backstop's); how many. Only the holder of the
        event's client can do it."""
        # Counted under the lock: a request that holds it may not have stored its room yet.
        async with self.lock(tenant):
            standing = 0
            for run_id in run_ids:
                standing += await match_rooms.standing(self._d, tenant, run_id)
            if standing == 0:
                return 0
            held = await self._client(tenant)
            if held is None:
                raise KitError(
                    "This container does not hold the event's Discord client.",
                    status=503,
                    code="discord_unavailable",
                )
            gone_all = 0
            for run_id in run_ids:
                gone = await match_rooms.remove(self._d, tenant, held[2].rest, run_id, None)
                gone_all += len(gone)
                await self._removed(tenant, run_id, gone, "cancelled")
        return gone_all

    async def backstop(self, application_id: str) -> None:
        """The rooms nobody released, removed about T+3 h, for every event the application's
        client serves from this container. A backstop answers no request: its `ref` names the
        run."""
        client = self._d.held(application_id)
        if client is None or client.status["status"] != "ready":
            return
        async with self._d.db.platform() as conn:
            rows = await conn.fetch(
                "SELECT tenant_id FROM bot_guild_routes WHERE application_id = $1", application_id
            )
        for row in rows:
            tenant = row["tenant_id"]
            try:
                await self._backstop(tenant, client.rest)
            except Exception:
                log.exception("the backstop of %s failed", tenant)

    async def _backstop(self, tenant: str, rest: Any) -> None:
        async with self.lock(tenant):
            for run in await match_rooms.overdue(self._d, tenant, self._d.now()):
                gone = await match_rooms.remove(self._d, tenant, rest, run, None)
                await self._removed(tenant, run, gone, "backstop")

    async def _removed(self, tenant: str, run: str, gone: list[str], reason: str) -> None:
        """Rooms gone without a request to answer: the voice state and the bus are told, the
        `ref` naming the run."""
        if not gone:
            return
        await self._watch.removed(tenant, gone)
        data = {"ref": {"module": "matches", "id": run}, "channel_ids": gone, "reason": reason}
        async with self._d.db.tenant(tenant) as conn:
            await self._d.outbox.add(conn, "bot.voice_channels.removed", data, version=1)
        await self._d.outbox.flush(tenant)

    async def run(
        self, application_id: str, sleep: Callable[[float], Awaitable[None]] = asyncio.sleep
    ) -> None:
        """The backstop, once a minute, while the client lives in this container."""
        while True:
            await sleep(TICK_S)
            try:
                await self.backstop(application_id)
            except Exception:
                log.exception("the backstop of application %s failed", application_id)
