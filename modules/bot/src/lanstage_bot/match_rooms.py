"""The voice rooms the bot makes for a run of the matches module (#129; contracts/bot.md, Match
voice): the lobby and the team rooms, in the event's `match_voice` category, kept in
`bot_match_rooms` by run and room key.

The bot only ever touches its own rooms: a move goes to the room it made for the request's room
key, a roster reads only those, and a release deletes only those, whatever channel ids a request
names, so no request can move people into, read or delete any other channel of the guild."""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from lanstage_kit import Event
from lanstage_kit.access import TenantContext

from .deps import Deps
from .guard import guarded, strip_foreign_links
from .rest import RestError

log = logging.getLogger("lanstage_bot.match_rooms")

LOBBY = "lobby"
BACKSTOP = timedelta(hours=3, minutes=15)
"""A run's rooms go this long after its first one, nobody having released them: the lobby opens
at about T-15, so about T+3 h (the step 7 plan)."""
VOICE, UNKNOWN_CHANNEL = 2, 10003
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

    @property
    def data(self) -> dict[str, Any]:
        return self.event.data

    @property
    def run_id(self) -> str:
        return str(self.data.get("run_id") or "")


async def rooms_of(d: Deps, tenant: str, run_id: str) -> dict[str, dict[str, Any]]:
    """The run's rooms by room key."""
    async with d.db.tenant(tenant) as conn:
        rows = await conn.fetch(
            "SELECT room_key, channel_id, name, team_id FROM bot_match_rooms WHERE run_id = $1",
            run_id,
        )
    return {r["room_key"]: dict(r) for r in rows}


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
) -> tuple[list[dict[str, Any]], list[str]] | None:
    """(the answer's channels, the channels made now) for the rooms asked for, each made once
    per run and key; None without a `match_voice` category to make them in. `on_made(key,
    row)` runs right after each room's row is stored, not at the end: a request that fails
    halfway is retried with those rooms already in `have`, so only here are they seen as new."""
    category = await _purpose(job.d, job.tenant, "match_voice")
    if category is None:
        log.warning("rooms for %s not made: no match_voice category is picked", job.tenant)
        return None
    have = await rooms_of(job.d, job.tenant, job.run_id)
    hosts = [h for h in [job.ctx["primary_hostname"]] if h]
    channels: list[dict[str, Any]] = []
    made: list[str] = []
    for room in rooms:
        if not isinstance(room, dict) or not room.get("room_key"):
            continue
        key, team = str(room["room_key"]), room.get("team_id")
        row = have.get(key)
        if row is None:
            # A name is the crew's words: no link off the event's hosts, at Discord's length.
            name = strip_foreign_links(str(room.get("name") or key), hosts)[:100] or key
            body = {"name": name, "type": VOICE, "parent_id": category}
            path = f"/guilds/{job.guild_id}/channels"
            created = await job.rest.request("POST", path, tenant=job.tenant, json=body)
            row = {"channel_id": str(created["id"]), "name": name, "team_id": team}
            try:
                await _store(job, key, row)
            except Exception:
                # Unstored, the room is invisible to the retry, the release and the backstop:
                # the retry would make a second one and this one would stay in the guild.
                await _unmake(job, row["channel_id"])
                raise
            have[key] = row
            made.append(row["channel_id"])
            if on_made is not None:
                await on_made(key, row)
        channels.append(
            {"channel_id": row["channel_id"], "name": row["name"], "team_id": row["team_id"]}
        )
    return channels, made


async def _store(job: Job, key: str, row: dict[str, Any]) -> None:
    team = row["team_id"]
    async with job.d.db.tenant(job.tenant) as conn:
        await conn.execute(
            "INSERT INTO bot_match_rooms (run_id, room_key, channel_id, name, team_id,"
            " made_at) VALUES ($1, $2, $3, $4, $5, $6)",
            job.run_id,
            key,
            row["channel_id"],
            row["name"],
            None if team is None else str(team),
            job.d.now(),
        )


async def _unmake(job: Job, channel: str) -> None:
    try:
        await job.rest.request("DELETE", f"/channels/{channel}", tenant=job.tenant)
    except RestError:
        log.warning("unstored room %s of %s not removed", channel, job.tenant, exc_info=True)


async def ping_lobby(job: Job, channel_id: str, name: str) -> None:
    """The lobby is open: a line in `#tournaments` with the room to join. It pings nobody."""
    target = await _purpose(job.d, job.tenant, "tournaments")
    if target is None:
        return
    body = guarded({"content": f"**{name}** is open. Join <#{channel_id}>."})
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
    body = guarded({"content": f"**{line['title']}**: lobby closed."})
    path = f"/channels/{line['channel_id']}/messages/{line['message_id']}"
    try:
        await rest.request("PATCH", path, tenant=tenant, json=body)
    except RestError:
        # The line stays as it was: someone may have deleted it, and a mention is no harm.
        log.warning("the lobby line of %s was not closed", tenant, exc_info=True)


async def remove(
    d: Deps, tenant: str, rest: Any, run_id: str, channel_ids: list[str] | None
) -> list[str]:
    """Deletes the run's rooms (those named, or all), which drops whoever is in them; the ones
    gone, also those someone deleted by hand. A room Discord keeps stays for the next release."""
    rooms = await rooms_of(d, tenant, run_id)
    have = [r["channel_id"] for r in rooms.values()]
    ours = have if channel_ids is None else [c for c in channel_ids if c in have]
    gone: list[str] = []
    for channel in ours:
        try:
            await rest.request("DELETE", f"/channels/{channel}", tenant=tenant)
        except RestError as exc:
            if exc.discord_code != UNKNOWN_CHANNEL:
                log.warning("room %s of %s not removed: %s", channel, tenant, exc)
                continue
        gone.append(channel)
    async with d.db.tenant(tenant) as conn:
        await conn.execute(
            "DELETE FROM bot_match_rooms WHERE run_id = $1 AND channel_id = ANY($2)", run_id, gone
        )
    lobby = rooms.get(LOBBY)
    if lobby is not None and lobby["channel_id"] in gone:
        await _close_line(d, tenant, rest, run_id)
    return gone


async def overdue(d: Deps, tenant: str, now: datetime) -> list[str]:
    """The runs whose rooms the backstop removes now."""
    async with d.db.tenant(tenant) as conn:
        rows = await conn.fetch(
            "SELECT run_id FROM bot_match_rooms GROUP BY run_id HAVING min(made_at) <= $1",
            now - BACKSTOP,
        )
    return [r["run_id"] for r in rows]
