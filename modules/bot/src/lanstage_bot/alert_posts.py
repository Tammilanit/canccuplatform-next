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
from typing import Any

from lanstage_kit import Event
from lanstage_kit.alert_message import merge

from .deps import Deps

PREFIX = "admin.alert."
SEEN = 50
"""Event ids kept per incident: the bus delivers at least once, and a repeat is dropped."""

Scope = str | None
"""An event's id, or None for the platform."""


@dataclass
class Post:
    incident_id: str
    view: dict[str, Any]
    channel_id: str | None
    message_id: str | None
    pending: list[dict[str, Any]]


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


async def record(d: Deps, event: Event) -> None:
    """Fold one `admin.alert.*` event into its incident; drop a repeated one."""
    if not event.type.startswith(PREFIX) or not event.data.get("deliver"):
        return
    incident = str(event.data.get("id") or "")
    if not incident:
        return
    item = {"event_id": event.id, "type": event.type, "data": event.data}
    table = _table(event.tenant)
    async with connection(d, event.tenant) as conn:
        row = await _locked(conn, table, incident)
        if row is None:
            made = await conn.fetchval(
                f"INSERT INTO {table} (incident_id, view, pending, seen, updated_at)"
                " VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5) ON CONFLICT DO NOTHING"
                " RETURNING true",
                incident,
                json.dumps(merge(None, event.type, event.data)),
                json.dumps([item]),
                json.dumps([event.id]),
                d.now(),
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
            json.dumps([*json.loads(row["pending"]), item]),
            json.dumps([*seen, event.id][-SEEN:]),
            d.now(),
        )


async def waiting(d: Deps, scope: Scope) -> list[Post]:
    """The incidents with events still to show, oldest change first."""
    async with connection(d, scope) as conn:
        rows = await conn.fetch(
            f"SELECT incident_id, view, channel_id, message_id, pending FROM {_table(scope)}"
            " WHERE pending <> '[]'::jsonb ORDER BY updated_at"
        )
    return [
        Post(
            r["incident_id"],
            json.loads(r["view"]),
            r["channel_id"],
            r["message_id"],
            json.loads(r["pending"]),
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
            f"UPDATE {_table(scope)} SET pending = $2::jsonb, channel_id = $3, message_id = $4"
            " WHERE incident_id = $1",
            post.incident_id,
            json.dumps(left),
            channel_id,
            message_id,
        )
    post.pending = [i for i in post.pending if i["event_id"] != event_id]
    post.channel_id, post.message_id = channel_id, message_id
