"""The personal Finals match messages, sent (contracts/bot.md, Finals match messages): the rows the
read wrote (finals_calls.py), each sent once by the reader's tick after the read.

A write that spans our database and another place: the row is committed first, and this step
finishes it, retried on a later tick until it went or is dropped. A person with an account here
is told through Notify: the `bot.finals.match_ready` event goes into the outbox in the same
transaction that settles the row, so it is told once. A person without one gets the same words as
the bot's own Discord message (they signed up through Discord); Discord's enforced nonce makes a
message sent just before a container died come back as the same message.

It waits, and is tried again a minute later, while quiet hours run (it is not urgent), the app
does not answer (what it said last may be over), admin's settings or the tenants module do not
answer, or Discord is busy. It is dropped once its match is no longer open in the last answer,
Finals or the `/finals` switch is off, or Discord refuses it for good (DMs closed): one refusal,
never a retry storm, and the others get theirs. The claim keeps a second container off a row
being sent. No log line names the person."""

from __future__ import annotations

import hashlib
import json
import logging
from datetime import datetime, timedelta
from typing import Any

import httpx

from . import finals_rooms, speech, store
from .deps import Deps
from .dev_dms import allowed
from .discord_api import DiscordRefused
from .finals_calls import READY, data, fresh, ready, team_of, words
from .finals_settings import command, on
from .guard import guarded

log = logging.getLogger("lanstage_bot.finals_calls_send")

CLAIM = timedelta(minutes=1)
LATER = timedelta(minutes=1)
ROOM_WAIT = timedelta(minutes=3)
"""How long a message waits for its team's voice room, made at the rooms' next tick (#1731)."""
QUIET = "quiet_hours"


def quiet(items: list[dict[str, Any]] | None, now: datetime) -> bool:
    """Quiet hours run now: a scheduled `quiet_hours` item the hall may see has started and not
    ended (Notify's own rule, contracts/notify.md, Delivery rules). An agenda that does not answer
    holds nothing: the message is not kept from people for a run of show nobody can read."""
    for item in items or []:
        if item.get("kind") != QUIET or item.get("status", "scheduled") != "scheduled":
            continue
        if item.get("visibility") not in ("public", "attendees"):
            continue
        start, end = item.get("starts_at"), item.get("ends_at")
        if not isinstance(start, str) or not isinstance(end, str):
            continue
        try:
            running = _at(start) <= now < _at(end)
        except ValueError:
            continue
        if running:
            return True
    return False


def _at(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def _nonce(tenant: str, match_id: str, user: str) -> str:
    """Discord's nonce is at most 25 characters; a retry of the same message sends the same."""
    return hashlib.sha256(f"{tenant}:call:{match_id}:{user}".encode()).hexdigest()[:25]


async def _claim(d: Deps, tenant: str, tried: list[str]) -> Any:
    now = d.now()
    async with d.db.tenant(tenant) as conn:
        return await conn.fetchrow(
            "UPDATE bot_finals_calls SET claimed_until = $2 WHERE (match_id, discord_user_id) = ("
            " SELECT match_id, discord_user_id FROM bot_finals_calls WHERE done_at IS NULL"
            " AND due_at <= $1 AND (claimed_until IS NULL OR claimed_until <= $1)"
            " AND NOT (match_id || ':' || discord_user_id = ANY($3::text[]))"
            " ORDER BY due_at, created_at LIMIT 1 FOR UPDATE SKIP LOCKED)"
            " RETURNING match_id, discord_user_id, season_id, created_at",
            now,
            now + CLAIM,
            tried,
        )


async def _settle(d: Deps, tenant: str, row: Any, outcome: str, event: Any = None) -> None:
    async with d.db.tenant(tenant) as conn:
        done = await conn.fetchval(
            "UPDATE bot_finals_calls SET done_at = $3, outcome = $4, claimed_until = NULL"
            " WHERE match_id = $1 AND discord_user_id = $2 AND done_at IS NULL RETURNING match_id",
            row["match_id"],
            row["discord_user_id"],
            d.now(),
            outcome,
        )
        if done is not None and event is not None:
            await d.outbox.add(conn, READY, event, version=1)


async def _later(d: Deps, tenant: str, row: Any) -> None:
    async with d.db.tenant(tenant) as conn:
        await conn.execute(
            "UPDATE bot_finals_calls SET claimed_until = NULL, due_at = $3"
            " WHERE match_id = $1 AND discord_user_id = $2",
            row["match_id"],
            row["discord_user_id"],
            d.now() + LATER,
        )


async def send(d: Deps, tenant: str, players: list[tuple[str, str]] | None = None) -> None:
    """Every match message of the event that is due, each tried once in this call. `players` is
    this tick's players answer, if the read asked; otherwise it is asked once, when a row gets
    that far."""
    ctx = await d.tenants.by_id(tenant)
    if ctx is None:
        return
    tried: list[str] = []
    hush: bool | None = None  # the run of show is read once per call, when a row needs it
    asked = players is not None
    while (row := await _claim(d, tenant, tried)) is not None:
        tried.append(f"{row['match_id']}:{row['discord_user_id']}")
        try:
            outcome = await _gate(d, ctx, row)
            if outcome is None and hush is None:
                hush = d.agenda is not None and quiet(await d.agenda.items(tenant), d.now())
            if outcome is None and hush:
                outcome = "wait"
            if outcome is None and not asked:
                players, asked = await fresh(d, tenant, row["season_id"]), True
            if outcome is None:  # no players: the app did not answer, the team is not known
                outcome = "wait" if players is None else await _one(d, ctx, row, players)
        except Exception:
            await _later(d, tenant, row)
            raise
        if outcome == "wait":
            await _later(d, tenant, row)
        elif outcome != "sent":
            await _settle(d, tenant, row, outcome)
    if tried:
        await d.outbox.flush(tenant)  # Notify's events now, not at the next read


async def _gate(d: Deps, ctx: Any, row: Any) -> str | None:
    """None to go on; `wait` for a later tick; `dropped` when it is no longer news."""
    tenant = ctx["tenant_id"]
    if not on(ctx):
        return "dropped"
    switch = await command(d, tenant)
    if switch is None:
        return "wait"  # admin away: whether this bot tells Finals cannot be known
    if not switch:
        return "dropped"  # off: one bot at a time, and a message told later is no news
    async with d.db.tenant(tenant) as conn:
        seen = await conn.fetchrow("SELECT view, failing_since FROM bot_finals_state")
    if seen is None or seen["view"] is None:
        return "dropped"
    if seen["failing_since"] is not None:
        return "wait"  # the app away: its match may be over by now
    v = json.loads(seen["view"])
    if v["season"]["id"] != row["season_id"]:
        return "dropped"
    if all(m["id"] != row["match_id"] for _, m in ready(v)):
        return "dropped"
    return None


async def _one(d: Deps, ctx: Any, row: Any, players: list[tuple[str, str]]) -> str:
    """`sent` (the row settled with it), `wait`, or how it ended."""
    tenant = ctx["tenant_id"]
    async with d.db.tenant(tenant) as conn:
        view = json.loads(await conn.fetchval("SELECT view FROM bot_finals_state"))
    team = team_of(view, players, row["match_id"], row["discord_user_id"])
    if team is None:
        return "moved"  # swapped out since the read; news again if swapped back in
    found = data(view, row["match_id"], team)
    if found is None:
        return "dropped"
    room = await finals_rooms.room_of(d, tenant, view["season"]["id"], team)
    if room is None and d.now() - row["created_at"] < ROOM_WAIT:
        if await finals_rooms.bound(d, tenant):
            return "wait"  # its room is on the way: the message names it
    found["room"] = room
    try:
        user_id = await d.users.by_discord(row["discord_user_id"])
    except httpx.HTTPError:
        log.warning("the tenants module did not answer a Finals match message of %s", tenant)
        return "wait"
    if user_id is not None:
        await _settle(d, tenant, row, "notify", {"user_id": user_id, **found})
        return "sent"
    return await _dm(d, tenant, row, found)


async def _dm(d: Deps, tenant: str, row: Any, found: dict[str, Any]) -> str:
    """The bot's own Discord message to a person without an account here."""
    user = row["discord_user_id"]
    if not await allowed(d, user):  # a dev host: only its allowlist
        return "dropped"
    async with d.db.tenant(tenant) as conn:
        app_id = await conn.fetchval("SELECT application_id FROM bot_bindings")
        token = None
        if app_id is not None:
            token = await store.bot_token(d.shared, d.secrets, conn, tenant, app_id)
    if token is None:
        return "dropped"  # no server bound: nobody to send it
    title, body = words(found, await speech.event(d, tenant))
    embed: dict[str, Any] = {"title": title[:256], "description": body[:4096]}
    look = None if d.look is None else await d.look.of(await d.tenants.by_id(tenant))
    if look is not None and look.color is not None:
        embed["color"] = look.color
    message: dict[str, Any] = {"content": "", "embeds": [embed], "components": []}
    message |= {"nonce": _nonce(tenant, row["match_id"], user), "enforce_nonce": True}
    try:
        opened = await d.discord.as_bot(
            token, "POST", "/users/@me/channels", {"recipient_id": user}
        )
        if opened.status_code >= 300:
            return _refused(tenant, opened.status_code)
        path = f"/channels/{opened.json()['id']}/messages"
        sent = await d.discord.as_bot(token, "POST", path, guarded(message))
    except DiscordRefused:
        return "wait"
    if sent.status_code >= 300:
        return _refused(tenant, sent.status_code)
    await _settle(d, tenant, row, "dm")
    return "sent"


def _refused(tenant: str, status: int) -> str:
    if status == 429 or status >= 500:
        return "wait"
    # DMs closed, or the person not in a server with the bot: for good, never asked again.
    log.info("a Finals match message of %s was refused: %s", tenant, status)
    return "refused"
