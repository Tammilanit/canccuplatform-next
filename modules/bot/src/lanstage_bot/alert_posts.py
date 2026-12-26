"""Alerts in Discord, what is recorded (#1303; contracts/bot.md, Alerts in Discord): every
`admin.alert.*` event admin marks `deliver` is folded into its incident's view and queued to be
shown, by whichever container hears it; the client's sender (alert_sender.py) shows it. An
event's incidents are its own (RLS); the platform's come from admin's platform stream and are
kept in the global table. Events admin does not mark `deliver` (outside the alert window, a
muted subject, deploy grace) change nothing here: nothing is posted for them."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from lanstage_kit import Event
from lanstage_kit.alert_message import merge

from .deps import Deps

PREFIX = "admin.alert."
READY = "admin.ready.reminded"
"""A reminder before the doors open (#1602): one message of its own, kept as its own post."""
READY_KEY = "ready:"
SEEN = 50
"""Event ids kept per incident: the bus delivers at least once, and a repeat is dropped."""
STALE = timedelta(hours=1)
"""An event queued longer ago is no news (a client away for hours): admin's webhook has carried
it after its minute, or keeps trying; the sender gives it back instead of posting it."""
KEPT = timedelta(days=7)
"""How long a closed incident's row stays, its message no longer edited; the bus's repeats of its
events are long over by then."""

Scope = str | None
"""An event's id, or None for the platform."""


@dataclass
class Post:
    incident_id: str
    view: dict[str, Any]
    channel_id: str | None
    message_id: str | None
    pending: list[dict[str, Any]]
    ping_owed: bool = False
    """The incident's first event went into the digest: its first message of its own pings."""


def _table(scope: Scope) -> str:
    return "bot_platform_alert_posts" if scope is None else "bot_alert_posts"


@asynccontextmanager
async def connection(d: Deps, scope: Scope) -> AsyncIterator[Any]:
    if scope is None:
        async with d.db.platform() as conn:
            yield conn
    else:
        async with d.db.tenant(scope) as conn:
            yield conn


async def _locked(conn: Any, table: str, incident: str) -> Any:
    return await conn.fetchrow(
        f"SELECT view, pending, seen FROM {table} WHERE incident_id = $1 FOR UPDATE", incident
    )


async def _shown_here(conn: Any, scope: Scope) -> bool:
    """Whether the audience has an alert channel: without one admin's webhook carries the event,
    and queueing it would post it, old news, the day a channel is picked."""
    if scope is None:
        return bool(await conn.fetchval("SELECT EXISTS (SELECT 1 FROM bot_platform_binding)"))
    return bool(
        await conn.fetchval(
            "SELECT EXISTS (SELECT 1 FROM bot_bindings)"
            " AND EXISTS (SELECT 1 FROM bot_purposes WHERE purpose = 'alerts')"
        )
    )


def stale(item: dict[str, Any], now: datetime) -> bool:
    """Queued over STALE ago, or of no known age: queued before items kept their time."""
    queued = item.get("queued_at")
    return not isinstance(queued, str) or now - datetime.fromisoformat(queued) > STALE


def stale_ready(item: dict[str, Any], now: datetime) -> bool:
    """A reminder before the doors open counts its hour from when it was due (its `due_at`), as
    admin may send it up to an hour late; one without counts from when it was queued."""
    due = (item.get("data") or {}).get("due_at")
    if not isinstance(due, str):
        return stale(item, now)
    return now - datetime.fromisoformat(due) > STALE


def is_ready(post: Post) -> bool:
    return post.incident_id.startswith(READY_KEY)


async def _record_ready(d: Deps, event: Event) -> None:
    """A reminder is a post of its own, keyed by its event, so a repeat finds it and is dropped;
    with no alert channel nothing is kept, as old news is no reminder."""
    if event.tenant is None:
        return
    now = d.now()
    item = {"event_id": event.id, "type": event.type, "data": event.data}
    item["queued_at"] = now.isoformat()
    async with connection(d, event.tenant) as conn:
        if not await _shown_here(conn, event.tenant):
            return
        await conn.execute(
            "INSERT INTO bot_alert_posts (incident_id, view, pending, seen, updated_at)"
            " VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5) ON CONFLICT DO NOTHING",
            READY_KEY + event.id,
            json.dumps({"ready": True, "closed": now.isoformat()}),
            json.dumps([item]),
            json.dumps([event.id]),
            now,
        )


async def record(d: Deps, event: Event) -> None:
    """Fold one `admin.alert.*` event into its incident, queued when the audience has an alert
    channel; drop a repeated one. The view is kept either way, so a channel picked mid-incident
    shows the whole incident with its next event. A reminder before the doors open is a post of
    its own (#1602)."""
    if event.type == READY:
        await _record_ready(d, event)
        return
    if not event.type.startswith(PREFIX) or not event.data.get("deliver"):
        return
    incident = str(event.data.get("id") or "")
    if not incident:
        return
    now = d.now()
    item = {"event_id": event.id, "type": event.type, "data": event.data}
    item["queued_at"] = now.isoformat()
    table = _table(event.tenant)
    async with connection(d, event.tenant) as conn:
        await conn.execute(
            f"DELETE FROM {table} WHERE pending = '[]'::jsonb AND view->>'closed' IS NOT NULL"
            " AND updated_at < $1",
            now - KEPT,
        )
        queued = [item] if await _shown_here(conn, event.tenant) else []
        row = await _locked(conn, table, incident)
        if row is None:
            made = await conn.fetchval(
                f"INSERT INTO {table} (incident_id, view, pending, seen, updated_at)"
                " VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5) ON CONFLICT DO NOTHING"
                " RETURNING true",
                incident,
                json.dumps(merge(None, event.type, event.data)),
                json.dumps(queued),
                json.dumps([event.id]),
                now,
            )
            if made:
                return
            # `FOR UPDATE` locks nothing while there is no row: another container's first event
            # of the incident was inserted meanwhile. The insert waited for it to commit, so a
            # new read sees it, and this event is folded in instead of lost.
            row = await _locked(conn, table, incident)
            if row is None:
                return
        seen = json.loads(row["seen"])
        if event.id in seen:
            return
        await conn.execute(
            f"UPDATE {table} SET view = $2::jsonb, pending = $3::jsonb, seen = $4::jsonb,"
            " updated_at = $5 WHERE incident_id = $1",
            incident,
            json.dumps(merge(json.loads(row["view"]), event.type, event.data)),
            json.dumps([*json.loads(row["pending"]), *queued]),
            json.dumps([*seen, event.id][-SEEN:]),
            now,
        )


async def waiting(d: Deps, scope: Scope) -> list[Post]:
    """The incidents with events still to show, oldest change first."""
    async with connection(d, scope) as conn:
        rows = await conn.fetch(
            f"SELECT incident_id, view, channel_id, message_id, pending, ping_owed"
            f" FROM {_table(scope)}"
            " WHERE pending <> '[]'::jsonb ORDER BY updated_at"
        )
    return [
        Post(
            r["incident_id"],
            json.loads(r["view"]),
            r["channel_id"],
            r["message_id"],
            json.loads(r["pending"]),
            r["ping_owed"],
        )
        for r in rows
    ]


async def shown(
    d: Deps, scope: Scope, post: Post, event_id: str, channel_id: str, message_id: str | None
) -> None:
    """One event is done (shown, or another route has it): off the queue, with the message."""
    async with connection(d, scope) as conn:
        row = await conn.fetchrow(
            f"SELECT pending FROM {_table(scope)} WHERE incident_id = $1 FOR UPDATE",
            post.incident_id,
        )
        if row is None:
            return
        left = [i for i in json.loads(row["pending"]) if i["event_id"] != event_id]
        await conn.execute(
            f"UPDATE {_table(scope)} SET pending = $2::jsonb, channel_id = $3, message_id = $4,"
            " ping_owed = $5 WHERE incident_id = $1",
            post.incident_id,
            json.dumps(left),
            channel_id,
            message_id,
            post.ping_owed,
        )
    post.pending = [i for i in post.pending if i["event_id"] != event_id]
    post.channel_id, post.message_id = channel_id, message_id
