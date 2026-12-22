"""Who carries each alert to Discord (#1303; contracts/admin.md, Delivery): the bot first, the
webhook fallback when the bot does not take it (E1), and "not delivered", retried every 5 minutes,
when neither can (E2).

Every `admin.alert.*` event the engine marks `deliver` becomes a delivery, kept before the event
goes on the bus, so the bot always finds it. The bot claims a delivery before it posts or edits
(`waiting` or `failed` → `bot`), and gives it back when Discord refuses it for good. One the bot
has not claimed after `WAIT` is the webhook's (`webhook`); one no route takes is `failed` and due
again `RETRY` later, the recovery too. A claim and the webhook's take are one atomic change each,
so the bot and the webhook never both send one event."""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta
from typing import Any, Protocol

from .alert_store import Scope

WAIT = timedelta(seconds=60)
"""The bot's turn: its posts go out within seconds while it is up."""
RETRY = timedelta(minutes=5)  # E2
CAP = 10
CAP_WINDOW = timedelta(minutes=10)  # O3: at most 10 messages per audience per 10 min
CLAIMABLE = ("waiting", "failed")


@dataclass(frozen=True)
class Delivery:
    event_id: str
    incident_id: str
    type: str
    data: dict[str, Any]
    created_at: datetime
    state: str = "waiting"
    """`waiting`, `bot`, `webhook` or `failed`."""
    next_at: datetime | None = None
    """When a `failed` one is tried again; a released one is due at once."""
    sent_at: datetime | None = None
    how: str | None = None
    """How the webhook carried it: `post`, `edit`, `digest` (it posted the digest) or `capped`."""
    message_id: str | None = None
    """The webhook's message: the incident's, or the digest's."""
    count: int = 0
    """A digest's alerts so far."""

    @classmethod
    def of(cls, envelope: dict[str, Any], now: datetime) -> Delivery:
        data = dict(envelope["data"])
        return cls(envelope["id"], str(data["id"]), envelope["type"], data, now)


def shown(row: Delivery | None) -> str | None:
    """An incident's `delivery` on the incidents API, from its newest delivery."""
    if row is None:
        return None
    if row.state == "failed":
        return "not_delivered"
    return "waiting" if row.state == "waiting" else "delivered"


class DeliveryStore(Protocol):
    async def add(self, scope: Scope, rows: list[Delivery]) -> None:
        """Keep each new one; one already kept (the same event id) stays as it is."""

    async def claim(self, scope: Scope, event_id: str) -> bool | None:
        """The bot takes it: True once it is the bot's, False when the webhook has it, None for
        an event admin does not hold."""

    async def release(self, scope: Scope, event_id: str, now: datetime) -> None: ...

    async def due(self, scope: Scope, now: datetime) -> list[Delivery]:
        """`waiting` for `WAIT`, or `failed` and due again, oldest first."""

    async def take(self, scope: Scope, row: Delivery) -> bool:
        """The webhook takes it, if it is still in the state read."""

    async def save(self, scope: Scope, row: Delivery) -> None: ...

    async def newest(self, scope: Scope, incident_ids: list[str]) -> dict[str, Delivery]: ...

    async def message_of(self, scope: Scope, incident_id: str) -> str | None:
        """The webhook's message for the incident, if it posted one."""

    async def sent_since(self, scope: Scope, since: datetime) -> list[Delivery]:
        """What the webhook carried since then, for the cap."""


def _key(scope: Scope) -> str:
    return "" if scope is None else scope


@dataclass
class MemoryDeliveryStore:
    rows: dict[str, dict[str, Delivery]] = field(default_factory=dict)

    def _of(self, scope: Scope) -> dict[str, Delivery]:
        return self.rows.setdefault(_key(scope), {})

    async def add(self, scope: Scope, rows: list[Delivery]) -> None:
        for row in rows:
            self._of(scope).setdefault(row.event_id, row)

    async def claim(self, scope: Scope, event_id: str) -> bool | None:
        row = self._of(scope).get(event_id)
        if row is None:
            return None
        if row.state in CLAIMABLE:
            self._of(scope)[event_id] = replace(row, state="bot", next_at=None)
            return True
        return row.state == "bot"

    async def release(self, scope: Scope, event_id: str, now: datetime) -> None:
        row = self._of(scope).get(event_id)
        if row is not None and row.state == "bot":
            self._of(scope)[event_id] = replace(row, state="failed", next_at=now)

    async def due(self, scope: Scope, now: datetime) -> list[Delivery]:
        found = [
            r
            for r in self._of(scope).values()
            if (r.state == "waiting" and r.created_at <= now - WAIT)
            or (r.state == "failed" and r.next_at is not None and r.next_at <= now)
        ]
        return sorted(found, key=lambda r: (r.created_at, r.event_id))

    async def take(self, scope: Scope, row: Delivery) -> bool:
        kept = self._of(scope).get(row.event_id)
        if kept is None or kept.state != row.state:
            return False
        self._of(scope)[row.event_id] = replace(kept, state="webhook")
        return True

    async def save(self, scope: Scope, row: Delivery) -> None:
        self._of(scope)[row.event_id] = row

    async def newest(self, scope: Scope, incident_ids: list[str]) -> dict[str, Delivery]:
        out: dict[str, Delivery] = {}
        for row in sorted(self._of(scope).values(), key=lambda r: (r.created_at, r.event_id)):
            if row.incident_id in incident_ids:
                out[row.incident_id] = row
        return out

    async def message_of(self, scope: Scope, incident_id: str) -> str | None:
        found = [
            r
            for r in self._of(scope).values()
            if r.incident_id == incident_id and r.how in ("post", "edit") and r.message_id
        ]
        found.sort(key=lambda r: (r.created_at, r.event_id))
        return found[-1].message_id if found else None

    async def sent_since(self, scope: Scope, since: datetime) -> list[Delivery]:
        return [
            r
            for r in self._of(scope).values()
            if r.state == "webhook" and r.sent_at is not None and r.sent_at >= since
        ]
