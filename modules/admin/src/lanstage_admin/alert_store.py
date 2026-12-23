"""Where incidents, facts and mutes live (D7): per event under RLS, or the platform's in global
tables. A scope is a tenant id, or None for the platform. Postgres is alert_db.py; this file holds
the protocol, the codec both share and the memory twin the tests use."""

from __future__ import annotations

from dataclasses import fields, replace
from datetime import date, datetime
from typing import Any, Protocol

from .alert_rules import Fact, Incident, Mute

Scope = str | None
_TIMES = {"since", "opened_at", "closed_at", "acked_at", "told_at", "last_told_at", "muted_until"}
# The columns an incident is selected on; the rest is its jsonb body.
_COLUMNS = ("id", "subject", "kind", "opened_at", "closed_at")


def _out(value: Any) -> Any:
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, tuple):
        return [_out(v) for v in value]
    return value


def _in(name: str, value: Any) -> Any:
    if name in _TIMES:
        return None if value is None else datetime.fromisoformat(value)
    if name == "flips":
        return tuple(datetime.fromisoformat(v) for v in value)
    if isinstance(value, list):
        return tuple(value)
    return value


def fact_json(fact: Fact) -> dict[str, Any]:
    return {f.name: _out(getattr(fact, f.name)) for f in fields(Fact)}


def fact_of(body: dict[str, Any]) -> Fact:
    names = {f.name for f in fields(Fact)}
    return Fact(**{k: _in(k, v) for k, v in body.items() if k in names})


def incident_body(inc: Incident) -> dict[str, Any]:
    return {f.name: _out(getattr(inc, f.name)) for f in fields(Incident) if f.name not in _COLUMNS}


def incident_of(row: dict[str, Any], body: dict[str, Any]) -> Incident:
    names = {f.name for f in fields(Incident)}
    known = {k: _in(k, v) for k, v in body.items() if k in names and k not in _COLUMNS}
    return Incident(**{k: row[k] for k in _COLUMNS}, **known)


class AlertStore(Protocol):
    async def facts(self, scope: Scope) -> dict[str, Fact]: ...

    async def put_fact(self, scope: Scope, fact: Fact) -> None: ...

    async def drop_fact(self, scope: Scope, subject: str) -> None: ...

    async def open_incidents(self, scope: Scope) -> dict[str, Incident]: ...

    async def save(self, scope: Scope, incidents: list[Incident]) -> set[str]:
        """Save each incident over the row it was read from, as its next `rev`; one saved by
        another since then (its `rev` moved on) is left as it is. The ids it saved."""
        ...

    async def incident(self, scope: Scope, incident_id: str) -> Incident | None: ...

    async def pending(self, scope: Scope) -> list[Incident]:
        """Incidents, open or closed, with events still queued (`Incident.outbox`)."""
        ...

    async def sent(self, scope: Scope, incident_id: str, event_ids: list[str]) -> None:
        """Take these events out of the incident's queue, leaving the rest of it as it is now."""
        ...

    async def incidents(
        self,
        scope: Scope,
        *,
        closed: bool | None,
        before: datetime | None,
        limit: int,
        kinds: tuple[str, ...] = (),
        before_id: str | None = None,
    ) -> list[Incident]:
        """Open, closed or (None) both, newest first, after the last one shown: opened before
        `before`, or at it with an id below `before_id` (one round opens several at one time);
        only `kinds` when given (History's filters)."""
        ...

    async def mutes(self, scope: Scope, now: datetime) -> dict[str, Mute]:
        """The mutes still running at `now`."""
        ...

    async def set_mute(self, scope: Scope, subject: str, mute: Mute | None) -> None: ...

    async def alert_tenants(self) -> list[str]: ...

    async def alerts_until(self) -> tuple[date, str | None] | None: ...

    async def set_alerts_until(self, day: date | None, actor: str, now: datetime) -> None: ...

    async def forget_tenant(self, tenant: str) -> None: ...

    async def sweep_platform(self, before: datetime) -> int:
        """Delete platform incidents closed before `before` (D8: 90 days)."""
        ...


class MemoryAlertStore:
    def __init__(self) -> None:
        self._facts: dict[Scope, dict[str, Fact]] = {}
        self._incidents: dict[Scope, dict[str, Incident]] = {}
        self._mutes: dict[Scope, dict[str, Mute]] = {}
        self._until: tuple[date, str | None] | None = None

    async def facts(self, scope: Scope) -> dict[str, Fact]:
        return dict(self._facts.get(scope, {}))

    async def put_fact(self, scope: Scope, fact: Fact) -> None:
        self._facts.setdefault(scope, {})[fact.subject] = fact

    async def drop_fact(self, scope: Scope, subject: str) -> None:
        self._facts.get(scope, {}).pop(subject, None)

    async def open_incidents(self, scope: Scope) -> dict[str, Incident]:
        found = self._incidents.get(scope, {}).values()
        return {i.subject: i for i in found if i.closed_at is None}

    async def save(self, scope: Scope, incidents: list[Incident]) -> set[str]:
        held = self._incidents.setdefault(scope, {})
        saved = set()
        for inc in incidents:
            if inc.id not in held or held[inc.id].rev == inc.rev:
                held[inc.id] = replace(inc, rev=inc.rev + 1)
                saved.add(inc.id)
        return saved

    async def incident(self, scope: Scope, incident_id: str) -> Incident | None:
        return self._incidents.get(scope, {}).get(incident_id)

    async def pending(self, scope: Scope) -> list[Incident]:
        found = [i for i in self._incidents.get(scope, {}).values() if i.outbox]
        return sorted(found, key=lambda i: i.opened_at)

    async def sent(self, scope: Scope, incident_id: str, event_ids: list[str]) -> None:
        held = self._incidents.get(scope, {})
        if incident_id in held:
            inc = held[incident_id]
            left = tuple(e for e in inc.outbox if e["id"] not in event_ids)
            held[incident_id] = replace(inc, outbox=left)

    async def incidents(
        self,
        scope: Scope,
        *,
        closed: bool | None,
        before: datetime | None,
        limit: int,
        kinds: tuple[str, ...] = (),
        before_id: str | None = None,
    ) -> list[Incident]:
        found = [
            i
            for i in self._incidents.get(scope, {}).values()
            if (closed is None or (i.closed_at is not None) == closed)
            and (
                before is None
                or i.opened_at < before
                or (before_id is not None and i.opened_at == before and i.id < before_id)
            )
            and (not kinds or i.kind in kinds)
        ]
        return sorted(found, key=lambda i: (i.opened_at, i.id), reverse=True)[:limit]

    async def mutes(self, scope: Scope, now: datetime) -> dict[str, Mute]:
        return {s: m for s, m in self._mutes.get(scope, {}).items() if m.until > now}

    async def set_mute(self, scope: Scope, subject: str, mute: Mute | None) -> None:
        if mute is None:
            self._mutes.get(scope, {}).pop(subject, None)
        else:
            self._mutes.setdefault(scope, {})[subject] = mute

    async def alert_tenants(self) -> list[str]:
        return sorted({s for s in (*self._facts, *self._incidents) if s is not None}, key=str)

    async def alerts_until(self) -> tuple[date, str | None] | None:
        return self._until

    async def set_alerts_until(self, day: date | None, actor: str, now: datetime) -> None:
        self._until = None if day is None else (day, actor)

    async def forget_tenant(self, tenant: str) -> None:
        for held in (self._facts, self._incidents, self._mutes):
            held.pop(tenant, None)

    async def sweep_platform(self, before: datetime) -> int:
        held = self._incidents.get(None, {})
        old = [k for k, i in held.items() if i.closed_at is not None and i.closed_at < before]
        for key in old:
            del held[key]
        return len(old)
