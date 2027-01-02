"""The voice rooms the bot makes for a run of the matches module (#129; contracts/bot.md, Match
voice): the lobby and the team rooms, in the event's `match_voice` category, kept in
`bot_match_rooms` by run and room key.

The bot only ever touches its own rooms: a move goes to the room it made for the request's room
key, a roster reads only those, and a release deletes only those, whatever channel ids a request
names, so no request can move people into, read or delete any other channel of the guild.

A room is recorded before Discord is asked to make it (#1431, the #1274 pattern): its row is
pending, `channel_id` null, until the room is stored. A room Discord made whose row was then not
stored is never deleted inline: the retry finds it (`_unstored`) and stores it, so no second room
is made for the run and key, and a retry that never comes leaves it to the backstop. Only a room
Discord made after the row was recorded is taken so (#1541): one the crew made by hand before,
under the same name, is never adopted or deleted.

The Finals teams' rooms (#1731, finals_voice.py) are kept here too, under runs named `finals:`
and made in the `finals_voice` category: the same machinery, with the Finals tick deciding when a
room is made and when it goes, so the tournament's backstop leaves them alone."""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from typing import Any

from lanstage_kit import Event
from lanstage_kit.access import TenantContext

from . import speech
from .deps import Deps
from .guard import guarded, strip_foreign_links
from .rest import RestError
from .texts import text

log = logging.getLogger("lanstage_bot.match_rooms")

LOBBY = "lobby"
FINALS_RUN = "finals:"
"""The prefix of the Finals teams' runs (finals_voice.py); a matches run id is a uuid."""
BACKSTOP = timedelta(hours=3, minutes=15)
"""A run's rooms go this long after its first one, nobody having released them: the lobby opens
at about T-15, so about T+3 h (the step 7 plan)."""
VOICE, UNKNOWN_CHANNEL = 2, 10003
DISCORD_EPOCH_MS = 1420070400000
CLOCK_SKEW = timedelta(minutes=1)
"""How far Discord's clock, which stamps a room's id, may be behind ours, which stamps `made_at`."""
LOBBY_LINE = "lobby_line"
"""bot_posts' kind of the lobby's line in `#tournaments`, keyed by run: edited once the room goes,
as a deleted room's mention reads "#unknown" (#1089)."""


@dataclass
class Job:
    """One matches request, in the container that holds the event's client."""

    d: Deps
    event: Event
    tenant: str
    ctx: TenantContext
    guild_id: str
    rest: Any
    """The client's RestClient: the event's own queue."""
    run: str | None = None
    """The run when no matches request names it (the Finals tick)."""

    @property
    def data(self) -> dict[str, Any]:
        return self.event.data

    @property
    def run_id(self) -> str:
        return self.run or str(self.data.get("run_id") or "")


async def rooms_of(d: Deps, tenant: str, run_id: str) -> dict[str, dict[str, Any]]:
    """The run's rooms by room key; a pending one is no room yet."""
    async with d.db.tenant(tenant) as conn:
        rows = await conn.fetch(
            "SELECT room_key, channel_id, name, team_id FROM bot_match_rooms"
            " WHERE run_id = $1 AND channel_id IS NOT NULL",
            run_id,
        )
    return {r["room_key"]: dict(r) for r in rows}


async def standing(d: Deps, tenant: str, run_id: str) -> int:
    """How many rooms the run still has, pending ones too: each is a room a release may find."""
    async with d.db.tenant(tenant) as conn:
        found = await conn.fetchval(
            "SELECT count(*) FROM bot_match_rooms WHERE run_id = $1", run_id
        )
    return int(found)


@dataclass(frozen=True)
class Pending:
    name: str
    """The name Discord was asked for."""
    parent: str | None
    """The category it was asked to make the room in; None on a row pending before that was
    kept."""
    since: datetime
    """When the row was recorded: Discord made the room after it, if at all."""


async def _pending(d: Deps, tenant: str, run_id: str) -> dict[str, Pending]:
    """The run's pending rooms by room key."""
    async with d.db.tenant(tenant) as conn:
        rows = await conn.fetch(
            "SELECT room_key, name, parent_id, made_at FROM bot_match_rooms"
            " WHERE run_id = $1 AND channel_id IS NULL",
            run_id,
        )
    return {r["room_key"]: Pending(r["name"], r["parent_id"], r["made_at"]) for r in rows}


def _created(channel_id: str) -> datetime:
    """When Discord made the channel: a snowflake's top bits are its milliseconds since 2015."""
    return datetime.fromtimestamp(((int(channel_id) >> 22) + DISCORD_EPOCH_MS) / 1000, UTC)


async def _unstored(
    d: Deps, tenant: str, rest: Any, guild_id: str, category: str, asked: Pending
) -> str | None:
    """The room an earlier try made for a pending row: the oldest voice room of its name in the
    category that no row holds and that Discord made after the row was recorded. One the crew
    made by hand under the same name while the row was pending would still be taken as the
    bot's; one made before never is."""
    channels = await rest.request("GET", f"/guilds/{guild_id}/channels", tenant=tenant)
    async with d.db.tenant(tenant) as conn:
        rows = await conn.fetch(
            "SELECT channel_id FROM bot_match_rooms WHERE channel_id IS NOT NULL"
        )
    held = {r["channel_id"] for r in rows}
    found = [
        str(c["id"])
        for c in channels
        if c.get("type") == VOICE
        and str(c.get("parent_id")) == category
        and c.get("name") == asked.name
        and str(c["id"]) not in held
        and _created(str(c["id"])) >= asked.since - CLOCK_SKEW
    ]
    return min(found, key=int) if found else None


async def _purpose(d: Deps, tenant: str, purpose: str) -> str | None:
    async with d.db.tenant(tenant) as conn:
        found = await conn.fetchval(
            "SELECT target_id FROM bot_purposes WHERE purpose = $1", purpose
        )
    return None if found is None else str(found)


async def make(
    job: Job,
    rooms: list[Any],
    on_made: Callable[[str, dict[str, Any]], Awaitable[None]] | None = None,
    purpose: str = "match_voice",
) -> tuple[list[dict[str, Any]], list[str]] | None:
    """(the answer's channels, the channels made now) for the rooms asked for, each made once
    per run and key; None without a `purpose` category to make them in. `on_made(key,
    row)` runs right after each room's row is stored, not at the end: a request that fails
    halfway is retried with those rooms already in `have`, so only here are they seen as new."""
    category = await _purpose(job.d, job.tenant, purpose)
    if category is None:
        log.warning("rooms for %s not made: no %s category is picked", job.tenant, purpose)
        return None
    have = await rooms_of(job.d, job.tenant, job.run_id)
    pending = await _pending(job.d, job.tenant, job.run_id)
    hosts = [h for h in [job.ctx["primary_hostname"]] if h]
    channels: list[dict[str, Any]] = []
    made: list[str] = []
    for room in rooms:
        if not isinstance(room, dict) or not room.get("room_key"):
            continue
        key, team = str(room["room_key"]), room.get("team_id")
        row = have.get(key)
        if row is None:
            # A name is the crew's words: no link off the event's hosts, at Discord's length,
            # trimmed as Discord trims it, so the retry's search finds the room by it.
            asked = pending.get(key)
            name = asked.name if asked else strip_foreign_links(str(room.get("name") or key), hosts)
            name = name[:100].strip() or key
            found = None
            if asked is not None:
                where = asked.parent or category
                look = replace(asked, name=name)
                found = await _unstored(job.d, job.tenant, job.rest, job.guild_id, where, look)
                if found is None and where != category:
                    await _repend(job, key, category)
            else:
                await _pend(job, key, name, team, category)
            if found is None:
                body = {"name": name, "type": VOICE, "parent_id": category}
                path = f"/guilds/{job.guild_id}/channels"
                created = await job.rest.request("POST", path, tenant=job.tenant, json=body)
                found = str(created["id"])
            row = {"channel_id": found, "name": name, "team_id": team}
            # A failure here leaves the row pending, and the room for the retry to find.
            await _store(job, key, row)
            have[key] = row
            made.append(row["channel_id"])
            if on_made is not None:
                await on_made(key, row)
        channels.append(
            {"channel_id": row["channel_id"], "name": row["name"], "team_id": row["team_id"]}
        )
    return channels, made


async def _pend(job: Job, key: str, name: str, team: Any, category: str) -> None:
    """The room's row before Discord is asked: committed alone, so the room Discord makes is
    never one no row knows. `made_at` starts the backstop's clock from here."""
    async with job.d.db.tenant(job.tenant) as conn:
        await conn.execute(
            "INSERT INTO bot_match_rooms (run_id, room_key, channel_id, name, team_id,"
            " made_at, parent_id) VALUES ($1, $2, NULL, $3, $4, $5, $6)",
            job.run_id,
            key,
            name,
            None if team is None else str(team),
            job.d.now(),
            category,
        )


async def _repend(job: Job, key: str, category: str) -> None:
    """No room in the category asked for before: the retry asks for it in the one picked now."""
    async with job.d.db.tenant(job.tenant) as conn:
        await conn.execute(
            "UPDATE bot_match_rooms SET parent_id = $3"
            " WHERE run_id = $1 AND room_key = $2 AND channel_id IS NULL",
            job.run_id,
            key,
            category,
        )


async def _store(job: Job, key: str, row: dict[str, Any]) -> None:
    async with job.d.db.tenant(job.tenant) as conn:
        stored = await conn.execute(
            "UPDATE bot_match_rooms SET channel_id = $3"
            " WHERE run_id = $1 AND room_key = $2 AND channel_id IS NULL",
            job.run_id,
            key,
            row["channel_id"],
        )
    if stored != "UPDATE 1":
        # The pending row went meanwhile (an unbind): the room is the retry's to find again.
        raise RuntimeError(f"the pending room {key} of {job.run_id} is gone")


async def ping_lobby(job: Job, channel_id: str, name: str) -> None:
    """The lobby is open: a line in `#tournaments` with the room to join. It pings nobody."""
    target = await _purpose(job.d, job.tenant, "tournaments")
    if target is None:
        return
    said = text(
        "match.lobby_open", await speech.event(job.d, job.tenant), name=name, channel=channel_id
    )
    body = guarded({"content": said})
    try:
        sent = await job.rest.request(
            "POST", f"/channels/{target}/messages", tenant=job.tenant, json=body
        )
    except RestError:
        log.warning("the lobby of %s was not announced", job.tenant, exc_info=True)
        return
    message = sent.get("id") if isinstance(sent, dict) else None
    if message is None:
        return
    async with job.d.db.tenant(job.tenant) as conn:
        await conn.execute(
            "INSERT INTO bot_posts (kind, key, channel_id, message_id, title, updated_at)"
            " VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (tenant_id, kind, key) DO UPDATE"
            " SET channel_id = EXCLUDED.channel_id, message_id = EXCLUDED.message_id,"
            " title = EXCLUDED.title, updated_at = EXCLUDED.updated_at",
            LOBBY_LINE,
            job.run_id,
            target,
            str(message),
            name,
            job.d.now(),
        )


async def _close_line(d: Deps, tenant: str, rest: Any, run_id: str) -> None:
    """The lobby's line once its room is gone: "lobby closed", no mention of the room."""
    async with d.db.tenant(tenant) as conn:
        line = await conn.fetchrow(
            "DELETE FROM bot_posts WHERE kind = $1 AND key = $2"
            " RETURNING channel_id, message_id, title",
            LOBBY_LINE,
            run_id,
        )
    if line is None or line["message_id"] is None:
        return
    said = text("match.lobby_closed", await speech.event(d, tenant), title=line["title"])
    body = guarded({"content": said})
    path = f"/channels/{line['channel_id']}/messages/{line['message_id']}"
    try:
        await rest.request("PATCH", path, tenant=tenant, json=body)
    except RestError:
        # The line stays as it was: someone may have deleted it, and a mention is no harm.
        log.warning("the lobby line of %s was not closed", tenant, exc_info=True)


async def remove(
    d: Deps,
    tenant: str,
    rest: Any,
    run_id: str,
    channel_ids: list[str] | None,
    purpose: str = "match_voice",
) -> list[str]:
    """Deletes the run's rooms (those named, or all), which drops whoever is in them; the ones
    gone, also those someone deleted by hand. A room Discord keeps stays for the next release."""
    rooms = await rooms_of(d, tenant, run_id)
    have = [r["channel_id"] for r in rooms.values()]
    ours = have if channel_ids is None else [c for c in channel_ids if c in have]
    gone = [c for c in ours if await _delete(tenant, rest, c)]
    async with d.db.tenant(tenant) as conn:
        await conn.execute(
            "DELETE FROM bot_match_rooms WHERE run_id = $1 AND channel_id = ANY($2)", run_id, gone
        )
    lobby = rooms.get(LOBBY)
    if lobby is not None and lobby["channel_id"] in gone:
        await _close_line(d, tenant, rest, run_id)
    # After the stored rooms are settled: their rows are gone, so a raise here would lose their
    # answer and their line for good, the next tick no longer knowing them.
    if channel_ids is None:
        gone += await _remove_pending(d, tenant, rest, run_id, purpose)
    return gone


async def _delete(tenant: str, rest: Any, channel: str) -> bool:
    """Whether the room is gone: deleted now, or by someone before."""
    try:
        await rest.request("DELETE", f"/channels/{channel}", tenant=tenant)
    except RestError as exc:
        if exc.discord_code != UNKNOWN_CHANNEL:
            log.warning("room %s of %s not removed: %s", channel, tenant, exc)
            return False
    return True


async def _remove_pending(d: Deps, tenant: str, rest: Any, run_id: str, purpose: str) -> list[str]:
    """The run's pending rooms, whose retry never came: the room an earlier try made goes, if
    Discord has it, and the row with it; one Discord keeps stays for the next release."""
    names = await _pending(d, tenant, run_id)
    if not names:
        return []
    async with d.db.tenant(tenant) as conn:
        guild = await conn.fetchval("SELECT guild_id FROM bot_bindings")
    category = await _purpose(d, tenant, purpose)
    gone: list[str] = []
    for key, asked in names.items():
        found, where = None, asked.parent or category
        try:
            if guild is not None and where is not None:
                found = await _unstored(d, tenant, rest, str(guild), where, asked)
            if found is not None and not await _delete(tenant, rest, found):
                continue
        except Exception:
            # The row stays pending: the next tick looks again.
            log.warning("pending room %s of %s not settled", key, tenant, exc_info=True)
            continue
        if found is not None:
            gone.append(found)
        async with d.db.tenant(tenant) as conn:
            await conn.execute(
                "DELETE FROM bot_match_rooms WHERE run_id = $1 AND room_key = $2"
                " AND channel_id IS NULL",
                run_id,
                key,
            )
    return gone


async def overdue(d: Deps, tenant: str, now: datetime) -> list[str]:
    """The matches runs whose rooms the backstop removes now; the Finals runs have their own."""
    async with d.db.tenant(tenant) as conn:
        rows = await conn.fetch(
            "SELECT run_id FROM bot_match_rooms WHERE NOT starts_with(run_id, $2)"
            " GROUP BY run_id HAVING min(made_at) <= $1",
            now - BACKSTOP,
            FINALS_RUN,
        )
    return [r["run_id"] for r in rows]
