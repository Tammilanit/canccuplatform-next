"""Routing a client's gateway events by guild (contracts/bot.md, The client pool, Routing; and
Privileged intents and data per event).

A guild's event is its guild route, and only when the route names the application this client
runs. Everything else is dropped before any handler sees it: a guild bound to no event or to
another application, an archived event, and a feed whose flag is off for the event. The shared
bot leaves a guild no event chose for it after 15 minutes; an own bot stays there and drops its
data. A guild that removes the bot ends its binding (`bot_removed`); one that is only unavailable
in an outage stays bound."""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable, Coroutine
from typing import Any

from lanstage_kit import tenant_scope
from lanstage_kit.access import TenantContext

from .deps import Deps
from .guard import guarded
from .guild import unbind
from .presence_tracker import named_bots
from .texts import text

log = logging.getLogger("lanstage_bot.router")

GUILDS, MEMBERS, VOICE, PRESENCES, MESSAGES = 1 << 0, 1 << 1, 1 << 7, 1 << 8, 1 << 9
REACTIONS = 1 << 10
INTENTS = GUILDS | MEMBERS | VOICE | PRESENCES | MESSAGES | REACTIONS
"""Presence and members are privileged; guild messages and reactions are not. Message content is
never asked for on the gateway (D5), so no gateway event carries a message's text: its one use,
a #photos picture after a crew reaction (#912, D5 amended), is a REST read the application's
portal switch alone allows (photo_reactions.py)."""

PHOTO_REACTIONS = frozenset(
    {
        "MESSAGE_REACTION_ADD",
        "MESSAGE_REACTION_REMOVE",
        "MESSAGE_REACTION_REMOVE_ALL",
        "MESSAGE_REACTION_REMOVE_EMOJI",
    }
)
"""A crew reaction in #photos (#912), and a moderator clearing a message's reactions, all or one
emoji's (#928), under the photo wall's flag; the handler is `photos`."""

FEEDS = {
    "PRESENCE_UPDATE": "bot.presence",
    "GUILD_MEMBER_ADD": "bot.members",
    "GUILD_MEMBER_UPDATE": "bot.members",
    "GUILD_MEMBER_REMOVE": "bot.members",
    "VOICE_STATE_UPDATE": "bot.voice",
    "MESSAGE_CREATE": "bot.messages",
}
"""Each feed of gateway data and the flag it belongs to."""

SNAPSHOT_PARTS = {
    "members": "bot.members",
    "presences": "bot.presence",
    "voice_states": "bot.voice",
}
"""The parts of GUILD_CREATE and of a members chunk (the answer to op 8) that are feeds' data,
each under its feed's flag."""

MATCH_VOICE_FLAG = "tournament.enabled"
"""The voice states the bot's match rooms need (room_watch.py), whatever `bot.voice` says: the
handler `match_voice` keeps only who is in those rooms."""

BOTS_SEEN = "BOTS_SEEN"
"""Not Discord's: the bots a feed event named whose flag is off, passed on alone (`bots`), so no
count takes a bot in when the members feed is off (contracts/bot.md, Counts)."""

GUILD_EVENTS = frozenset(
    {
        "CHANNEL_CREATE",
        "CHANNEL_UPDATE",
        "CHANNEL_DELETE",
        "THREAD_CREATE",
        "THREAD_UPDATE",
        "THREAD_DELETE",
        "GUILD_ROLE_CREATE",
        "GUILD_ROLE_UPDATE",
    }
)
"""The guild's channels and its @everyone role, which say what everyone can see (D4): no feed's
data, so under no flag; the `guild` handler gets them with the snapshot's channels."""

LEAVE_AFTER_S = 15 * 60
FRESH_S = 10.0
"""How long a route or an event's flags are read from memory; the pool's tick is as long."""

EPHEMERAL = 64

Handler = Callable[[str, dict[str, Any]], Awaitable[None]]
"""(gateway event, its data), run inside the event's tenant."""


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
        self._routes_at = -FRESH_S


class Router:
    def __init__(
        self,
        d: Deps,
        application_id: str,
        directory: Directory,
        *,
        handlers: dict[str, Handler] | None = None,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self._d = d
        self.application_id = application_id
        self._directory = directory
        self._handlers = handlers or {}
        """By feed flag, and `interaction` for a command's handler (step 6, link 3)."""
        self._sleep = sleep
        self.rest: Any = None
        """The client's RestClient, set once the client exists."""
        self._leaving: dict[str, asyncio.Task[None]] = {}
        self._tasks: set[asyncio.Task[None]] = set()
        self._reacting: dict[str, asyncio.Task[None]] = {}
        """Per message, its last reaction's task: the next one waits for it (`_in_order`)."""
        self.guilds: set[str] = set()
        """The guilds the client is in, from their snapshots: the feeds seed only those, so a
        route to a guild the bot is not in sends Discord no request that it would refuse."""

    @property
    def shared(self) -> bool:
        return self._d.shared is not None and self.application_id == self._d.shared.application_id

    async def dispatch(self, event: str, data: dict[str, Any]) -> None:
        """Runs inside the gateway's receive loop: what waits on another service (an unbind's
        database, outbox and audit; an interaction's lookups and Discord answer) runs as its own
        task, so a slow service never holds the client's other guilds or its heartbeat ACK."""
        if event == "GUILD_CREATE":
            self.guilds.add(str(data.get("id")))
            await self._guild_seen(str(data.get("id")))
            await self._parts(event, data, data.get("id"))
        elif event == "GUILD_MEMBERS_CHUNK":
            await self._parts(event, data, data.get("guild_id"))
        elif event == "GUILD_DELETE":
            self._guild_gone(str(data.get("id")), data.get("unavailable") is True)
        elif event == "INTERACTION_CREATE":
            self._later(self._interaction(data), event)
        elif event in PHOTO_REACTIONS:
            self._in_order(str(data.get("message_id")), self._reaction(event, data), event)
        elif event in FEEDS:
            await self._feed(event, data)
        elif event in GUILD_EVENTS:
            await self._guild_event(event, data)

    async def _ours(self, guild_id: str, *, fresh: bool = False) -> str | None:
        """The event of a guild bound for this application."""
        route = await self._directory.route(guild_id, fresh=fresh)
        return route[0] if route is not None and route[1] == self.application_id else None

    async def _live(self, tenant: str) -> TenantContext | None:
        ctx = await self._directory.context(tenant)
        return None if ctx is None or ctx["status"] == "archived" else ctx

    async def _guild_seen(self, guild_id: str) -> None:
        if await self._ours(guild_id, fresh=True) is not None:
            self._stay(guild_id)
        elif self.shared and guild_id not in self._leaving:
            task = asyncio.create_task(self._leave_later(guild_id))
            self._leaving[guild_id] = task

    def _stay(self, guild_id: str) -> None:
        task = self._leaving.pop(guild_id, None)
        if task is not None:
            task.cancel()

    async def _leave_later(self, guild_id: str) -> None:
        """A plain invite link, a bind that failed, a guild bound to another event's own bot:
        the shared bot keeps no data of a guild no event chose for it."""
        await self._sleep(LEAVE_AFTER_S)
        self._leaving.pop(guild_id, None)
        if await self._ours(guild_id, fresh=True) is not None:
            return
        try:
            await self.rest.request("DELETE", f"/users/@me/guilds/{guild_id}")
        except Exception:
            log.warning("leaving unbound guild %s failed", guild_id, exc_info=True)

    def _later(self, job: Coroutine[Any, Any, None], event: str) -> asyncio.Task[None]:
        async def run() -> None:
            try:
                await job
            except Exception:
                log.exception("handling %s failed", event)

        task = asyncio.create_task(run())
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return task

    def _in_order(self, key: str, job: Coroutine[Any, Any, None], event: str) -> None:
        """As `_later`, but after the task before it of the same key: one message's reactions
        are handled one at a time, in the order Discord sent them (#912)."""
        before = self._reacting.get(key)

        async def after() -> None:
            if before is not None:
                await asyncio.wait({before})
            await job

        task = self._reacting[key] = self._later(after(), event)

        def done(_: asyncio.Task[None]) -> None:
            if self._reacting.get(key) is task:
                del self._reacting[key]

        task.add_done_callback(done)

    async def idle(self) -> None:
        """Until the work handed to tasks is done (tests, and a client that stops)."""
        while self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)

    def _guild_gone(self, guild_id: str, unavailable: bool) -> None:
        if unavailable:  # a Discord outage: the binding stays
            return
        self.guilds.discard(guild_id)
        self._stay(guild_id)
        self._later(self._removed(guild_id), "GUILD_DELETE")

    async def _removed(self, guild_id: str) -> None:
        tenant = await self._ours(guild_id, fresh=True)
        if tenant is not None:
            await unbind(self._d, tenant, "bot_removed", None, guild_id=guild_id)
            self._directory.forget()

    async def _answer(self, data: dict[str, Any], key: str) -> None:
        """A short private answer in the person's language (texts.py)."""
        path = f"/interactions/{data.get('id')}/{data.get('token')}/callback"
        content = text(key, data.get("locale"))
        body = {"type": 4, "data": guarded({"content": content, "flags": EPHEMERAL})}
        try:
            await self.rest.request("POST", path, json=body)
        except Exception:
            log.warning("answering interaction %s failed", data.get("id"), exc_info=True)

    async def _interaction(self, data: dict[str, Any]) -> None:
        guild_id = data.get("guild_id")
        if guild_id is None:
            # A direct message: an own application's belongs to its event; the shared bot
            # cannot tell which event a person means.
            tenant = None if self.shared else await self._directory.own_event(self.application_id)
            if tenant is None:
                await self._answer(data, "outside")
                return
        else:
            tenant = await self._ours(str(guild_id))
            if tenant is None:
                await self._answer(data, "not_connected")
                return
        if await self._live(tenant) is None:
            await self._answer(data, "ended")
            return
        await self._run("interaction", tenant, "INTERACTION_CREATE", data)

    async def _feed(self, event: str, data: dict[str, Any]) -> None:
        guild_id = data.get("guild_id")
        if guild_id is None:
            return  # a direct message's text is no feed of any event
        tenant = await self._ours(str(guild_id))
        if tenant is None:
            return
        ctx = await self._live(tenant)
        if ctx is None:
            return
        flag = FEEDS[event]
        tournament = ctx["flags"].get(MATCH_VOICE_FLAG, False)
        if event == "VOICE_STATE_UPDATE" and tournament:
            await self._run("match_voice", tenant, event, data)
        if event == "MESSAGE_CREATE" and tournament:  # a clip in #tournaments (#951)
            await self._run("footage", tenant, event, data)
        # A flag the context does not carry is off: no data of a feed nobody switched on.
        if ctx["flags"].get(flag, False):
            await self._run(flag, tenant, event, data)
        elif event != "GUILD_MEMBER_REMOVE" and (bots := named_bots(data)):
            await self._run("guild", tenant, BOTS_SEEN, {"bots": bots})

    async def _reaction(self, event: str, data: dict[str, Any]) -> None:
        guild_id = data.get("guild_id")
        tenant = None if guild_id is None else await self._ours(str(guild_id))
        ctx = None if tenant is None else await self._live(tenant)
        if tenant is not None and ctx is not None and ctx["flags"].get("screen.photos", False):
            await self._run("photos", tenant, event, data)

    async def _parts(self, event: str, data: dict[str, Any], guild_id: Any) -> None:
        """The guild's snapshot or a members chunk, each feed's part dropped before the handler
        when its flag is off, like the feed's own events; the bots it names go on as `bots`."""
        tenant = None if guild_id is None else await self._ours(str(guild_id))
        ctx = None if tenant is None else await self._live(tenant)
        if tenant is None or ctx is None:
            return
        kept = {
            k: v
            for k, v in data.items()
            if k not in SNAPSHOT_PARTS or ctx["flags"].get(SNAPSHOT_PARTS[k], False)
        }
        kept["bots"] = named_bots(data)
        await self._run("guild", tenant, event, kept)
        if "voice_states" in data and ctx["flags"].get(MATCH_VOICE_FLAG, False):
            voice = {"id": guild_id, "voice_states": data["voice_states"]}
            await self._run("match_voice", tenant, event, voice)

    async def _guild_event(self, event: str, data: dict[str, Any]) -> None:
        guild_id = data.get("guild_id")
        tenant = None if guild_id is None else await self._ours(str(guild_id))
        if tenant is not None and await self._live(tenant) is not None:
            await self._run("guild", tenant, event, data)

    async def _run(self, key: str, tenant: str, event: str, data: dict[str, Any]) -> None:
        handler = self._handlers.get(key)
        if handler is None:
            return
        try:
            with tenant_scope(tenant):
                await handler(event, data)
        except Exception:
            # One event's bad data or a handler's bug never stops another guild's handling.
            log.exception("handling %s for %s failed", event, tenant)

    def close(self) -> None:
        for task in self._leaving.values():
            task.cancel()
        self._leaving.clear()
