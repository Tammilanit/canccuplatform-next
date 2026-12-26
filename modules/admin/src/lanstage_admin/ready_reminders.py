"""The reminders before the doors open (#1602; the hardening plan's U5; contracts/admin.md, The
control center and the crew desk): a week before the doors, the day before at noon in the
event's time zone, and two hours before the doors, admin says in Discord what is still left, by
the way the crew alerts go (`admin.ready.reminded`, which the bot posts in the `alerts` channel).

Nothing is sent when all is ready, for an event that is not a draft, or while the bot is not
connected (its own `bot.discord` check). Each reminder is kept per doors' time before it is sent,
so moving the doors makes new ones and a restart or a second container never sends one twice; a
send the bus refused goes again with the same id on a later round, while its doors' time is
still the event's and something is still left. One more than an hour late is
dropped: old news is no reminder. The round runs under the alert engine's lease (main.py).
"""

from __future__ import annotations

import json
import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import datetime, time, timedelta
from typing import Any, Protocol
from zoneinfo import ZoneInfo

from lanstage_kit import Bus
from lanstage_kit.envelope import parse_envelope

from .ready_reads import Readiness

log = logging.getLogger("lanstage.admin")

EVENT = "admin.ready.reminded"
EVENT_VERSION = 1
REMINDERS = ("week", "day", "hours")
NOON = time(12, 0)
LATE = timedelta(hours=1)
EVERY = timedelta(minutes=1)
BOT = "bot.discord"


@dataclass(frozen=True)
class Draft:
    """A draft event as tenants lists it: its doors' time (None while unset) and time zone."""

    tenant_id: str
    doors_at: datetime | None
    time_zone: str


def due_times(doors: datetime, zone: str) -> dict[str, datetime]:
    """When each reminder is due: noon in the event's zone 7 days and 1 day before the doors'
    date, and two hours before the doors."""
    tz = ZoneInfo(zone)
    day = doors.astimezone(tz).date()

    def noon(days: int) -> datetime:
        return datetime.combine(day - timedelta(days=days), NOON, tz).astimezone(doors.tzinfo)

    return {"week": noon(7), "day": noon(1), "hours": doors - timedelta(hours=2)}


def message_data(which: str, due: datetime, draft: Draft, readiness: Readiness) -> dict[str, Any]:
    """`due_at` lets the bot drop one more than an hour past it, as admin does (contracts/admin.md),
    however late admin sent it."""
    assert draft.doors_at is not None
    left = readiness.left()
    return {
        "reminder": which,
        "due_at": due.isoformat(),
        "doors_at": draft.doors_at.isoformat(),
        "time_zone": draft.time_zone,
        "left": [{"id": c.id, "text": c.text, "severity": c.severity} for c in left],
        "ready": len(readiness.checks) - len(left),
        "checked": len(readiness.checks),
    }


@dataclass(frozen=True)
class Kept:
    doors_at: datetime
    reminder: str
    due_at: datetime
    event: dict[str, Any]


class ReminderStore(Protocol):
    async def has(self, tenant: str, doors_at: datetime, reminder: str) -> bool: ...

    async def keep(self, tenant: str, kept: Kept) -> bool:
        """Kept before it is sent; False when it was already (another round, a restart)."""
        ...

    async def unsent(self, tenant: str, due_since: datetime) -> list[Kept]: ...

    async def sent(self, tenant: str, doors_at: datetime, reminder: str, at: datetime) -> None: ...


@dataclass
class MemoryReminderStore:
    rows: dict[tuple[str, datetime, str], tuple[Kept, datetime | None]] = field(
        default_factory=dict
    )

    async def has(self, tenant: str, doors_at: datetime, reminder: str) -> bool:
        return (tenant, doors_at, reminder) in self.rows

    async def keep(self, tenant: str, kept: Kept) -> bool:
        key = (tenant, kept.doors_at, kept.reminder)
        if key in self.rows:
            return False
        self.rows[key] = (kept, None)
        return True

    async def unsent(self, tenant: str, due_since: datetime) -> list[Kept]:
        return [
            k
            for (t, _, _), (k, at) in self.rows.items()
            if t == tenant and at is None and k.due_at >= due_since
        ]

    async def sent(self, tenant: str, doors_at: datetime, reminder: str, at: datetime) -> None:
        key = (tenant, doors_at, reminder)
        if key in self.rows:
            self.rows[key] = (self.rows[key][0], at)


Drafts = Callable[[], Awaitable[list[Draft]]]
ReadOne = Callable[[str], Awaitable[Readiness | None]]
"""The event's readiness as the list reads it; None while the bot is switched off there."""


class ReadyReminders:
    def __init__(
        self,
        drafts: Drafts,
        readiness: ReadOne,
        store: ReminderStore,
        bus: Bus,
        clock: Callable[[], datetime],
    ) -> None:
        self.drafts = drafts
        self.readiness = readiness
        self.store = store
        self.bus = bus
        self.clock = clock
        self._last: datetime | None = None

    async def round(self) -> None:
        """At most once a minute, from the lease's 10-second round."""
        now = self.clock()
        if self._last is not None and now - self._last < EVERY:
            return
        self._last = now
        await self.tick()

    async def tick(self) -> None:
        now = self.clock()
        for draft in await self.drafts():
            try:
                await self._event(draft, now)
            except Exception:
                # One event's trouble never holds another's reminders.
                log.exception("the reminders of %s failed this round", draft.tenant_id)

    async def _event(self, draft: Draft, now: datetime) -> None:
        await self._retry(draft, now)
        if draft.doors_at is None:
            return
        for which, due in due_times(draft.doors_at, draft.time_zone).items():
            if not due <= now <= due + LATE:
                continue
            if await self.store.has(draft.tenant_id, draft.doors_at, which):
                continue
            readiness = await self.readiness(draft.tenant_id)
            if readiness is None or not _bot_connected(readiness) or not readiness.left():
                # Not kept: within the hour a later round sends it, should that change.
                continue
            event = self.bus.envelope(
                EVENT,
                message_data(which, due, draft, readiness),
                version=EVENT_VERSION,
                tenant=draft.tenant_id,
            )
            kept = Kept(draft.doors_at, which, due, json.loads(event.to_json()))
            if await self.store.keep(draft.tenant_id, kept):
                await self._send(draft.tenant_id, kept, now)

    async def _retry(self, draft: Draft, now: datetime) -> None:
        """Sends again what the bus refused, but only while it is still true: a kept reminder
        names the doors' time and the list of its day. Doors that moved or were cleared, or an
        event that became ready meanwhile, make it old news, so it is marked done unsent (the
        new doors get their own)."""
        unsent = await self.store.unsent(draft.tenant_id, now - LATE)
        if not unsent:
            return
        current = [k for k in unsent if k.doors_at == draft.doors_at]
        readiness = await self.readiness(draft.tenant_id) if current else None
        for kept in unsent:
            if kept in current and readiness is not None and readiness.left():
                if _bot_connected(readiness):
                    await self._send(draft.tenant_id, kept, now)
                # Else kept for a later round within the hour, like a new one.
                continue
            await self.store.sent(draft.tenant_id, kept.doors_at, kept.reminder, now)

    async def _send(self, tenant: str, kept: Kept, now: datetime) -> None:
        if now > kept.due_at + LATE:
            return
        try:
            await self.bus.send(parse_envelope(json.dumps(kept.event)))
        except Exception as exc:
            log.warning("a reminder was not sent yet (%s); next round", type(exc).__name__)
            return
        await self.store.sent(tenant, kept.doors_at, kept.reminder, now)


def _bot_connected(readiness: Readiness) -> bool:
    """The bot's own check says it is in the event's Discord; no answer is not connected."""
    return any(c.id == BOT and c.ready for c in readiness.checks)
