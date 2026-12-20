"""The alert engine (O2: in admin, beside the health checks): every 10 seconds, on the one container
that holds the lease (alert_lease.py, E15), it steps the platform and every event with facts or
incidents through the rules (alert_rules.py), keeps what changed in Postgres and emits the
`admin.alert.*` events: an event's on its stream, the platform's on admin's platform stream (D3).

Ack, mute and unmute come from people (the API) on any container; each is audited (O4).
"""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable, Mapping
from datetime import datetime, time, timedelta
from typing import Any, Protocol
from zoneinfo import ZoneInfo

from lanstage_kit import Bus, KitError, new_id

from .alert_clients import LiveEvent
from .alert_facts import PartWatch, fold_zones, storage_fact
from .alert_rules import Context, Fact, Incident, Mute, Timing, ack, mute, step
from .alert_settings import storage_mark, timing_of
from .alert_store import AlertStore, Scope
from .alert_window import event_window, platform_window
from .health import Check

log = logging.getLogger("lanstage.admin")
RETENTION = timedelta(days=90)  # D8: the platform's health history
MUTE_CHOICES = ("15m", "1h", "until_0600", "event_end")  # U6 A: never forever
EVENT_VERSION = 1


class Others(Protocol):
    async def live(self) -> dict[str, LiveEvent]: ...

    async def quiet(self, tenant: str) -> bool: ...

    async def storage(self, tenant: str) -> tuple[int, int] | None: ...


class NoOthers:
    """No other module to ask: nothing is live (tests and a stack without the engine's reads)."""

    async def live(self) -> dict[str, LiveEvent]:
        return {}

    async def quiet(self, tenant: str) -> bool:
        return False

    async def storage(self, tenant: str) -> tuple[int, int] | None:
        return None


Settings = Callable[[str], Awaitable[Mapping[str, Any]]]
"""The event's admin settings (the alert group among them)."""
Audit = Callable[[Scope, str, str, str, dict[str, Any]], Awaitable[None]]
"""(tenant or None, actor user id, action, target id, changes): tenants' audit log."""


class MuteRefused(KitError):
    def __init__(self, message: str) -> None:
        super().__init__(message, status=400, code="invalid_request")


def mute_until(choice: str, now: datetime, zone: str, ends_at: datetime | None) -> datetime:
    """When a mute chosen as `choice` ends (U6 A); "until 06:00" in the event's zone."""
    if choice == "15m":
        return now + timedelta(minutes=15)
    if choice == "1h":
        return now + timedelta(hours=1)
    if choice == "until_0600":
        local = now.astimezone(ZoneInfo(zone))
        six = datetime.combine(local.date(), time(6), tzinfo=local.tzinfo)
        return (
            six
            if six > local
            else datetime.combine(local.date() + timedelta(days=1), time(6), tzinfo=local.tzinfo)
        )
    if choice == "event_end":
        if ends_at is None or ends_at <= now:
            raise MuteRefused("the event has no end ahead to mute until")
        return ends_at
    raise MuteRefused(f"mute for one of {', '.join(MUTE_CHOICES)}")


def not_found() -> KitError:
    return KitError("no such incident", status=404, code="not_found")


class AlertEngine:
    def __init__(
        self,
        store: AlertStore,
        bus: Bus,
        others: Others,
        settings: Settings,
        audit: Audit,
        clock: Callable[[], datetime],
    ) -> None:
        self.store = store
        self.bus = bus
        self.others = others
        self.settings = settings
        self.audit = audit
        self.clock = clock
        self.parts = PartWatch()

    async def in_window(self, scope: Scope) -> bool:
        live = await self.others.live()
        if scope is None:
            until = await self.store.alerts_until()
            day = until[0] if until else None
            return platform_window(any_live=bool(live), alerts_until=day, now=self.clock())
        quiet = await self.others.quiet(scope) if scope in live else False
        return event_window("live" if scope in live else "not_live", quiet=quiet)

    async def tick(self, check: Check | None) -> None:
        """One round: the platform from the latest check, then every event."""
        if check is not None:
            self.parts.observe(check)
        now = self.clock()
        if self.parts.checked:
            # Before a new engine's first check every part would look gone, and an open platform
            # incident would close as "back" only to open again on the next check.
            await self._step(None, self.parts.folded(), Timing(), self.parts.grace, now)
        tenants = {*await self.store.alert_tenants(), *await self.others.live()}
        for tenant in sorted(tenants):
            try:
                timing = timing_of(await self.settings(tenant))
                facts = fold_zones(await self.store.facts(tenant))
                await self._step(tenant, facts, timing, {}, now)
            except Exception:
                # One event's trouble never holds the others' alerts.
                log.exception("alerts of an event failed", extra={"tenant": tenant})

    async def _step(
        self,
        scope: Scope,
        facts: Mapping[str, Fact],
        timing: Timing,
        grace: Mapping[str, datetime],
        now: datetime,
    ) -> None:
        open_incidents = await self.store.open_incidents(scope)
        if not open_incidents and all(f.ok for f in facts.values()):
            return
        audience = "platform" if scope is None else "event"
        ctx = Context(
            now, audience, await self.in_window(scope), await self.store.mutes(scope, now), grace
        )
        outcomes = step(facts, open_incidents, ctx, timing, new_id)
        if not outcomes:
            return
        await self.store.save(scope, [o.incident for o in outcomes])
        for outcome in outcomes:
            if outcome.event:
                await self._emit(scope, outcome.event, outcome.data)

    async def _emit(self, scope: Scope, type_: str, data: dict[str, Any]) -> None:
        if scope is None:
            await self.bus.publish(type_, data, version=EVENT_VERSION, platform=True)
        else:
            await self.bus.publish(type_, data, version=EVENT_VERSION, tenant=scope)

    async def _incident(self, scope: Scope, incident_id: str) -> Incident:
        found = await self.store.incident(scope, incident_id)
        if found is None:
            raise not_found()
        return found

    async def ack(self, scope: Scope, incident_id: str, user: str, note: str | None) -> Incident:
        inc = await self._incident(scope, incident_id)
        inc, data = ack(inc, user, note, self.clock(), await self.in_window(scope))
        if data is not None:
            await self.store.save(scope, [inc])
            await self._emit(scope, "admin.alert.acked", data)
            await self._audited(scope, user, "admin.alert.acked", inc, {"acked": [None, True]})
        return inc

    async def mute(
        self, scope: Scope, incident_id: str, until: datetime | None, user: str, note: str | None
    ) -> Incident:
        """Mute the incident's subject until `until` (U7: no alerts, reminders or auto-fix), or
        end its mute with `None`."""
        inc = await self._incident(scope, incident_id)
        await self.store.set_mute(scope, inc.subject, Mute(until, user, note) if until else None)
        was = inc.muted_until
        inc, data = mute(inc, until, user, note, self.clock(), await self.in_window(scope))
        await self.store.save(scope, [inc])
        await self._emit(scope, "admin.alert.muted", data)
        action = "admin.alert.muted" if until else "admin.alert.unmuted"
        changes = {"muted_until": [was.isoformat() if was else None, data["until"]]}
        await self._audited(scope, user, action, inc, changes)
        return inc

    async def _audited(
        self, scope: Scope, user: str, action: str, inc: Incident, changes: dict[str, list[Any]]
    ) -> None:
        changed = {k: {"old": old, "new": new} for k, (old, new) in changes.items()}
        await self.audited_change(scope, user, action, inc.id, changed)

    async def audited_change(
        self, scope: Scope, user: str, action: str, target: str, changes: dict[str, Any]
    ) -> None:
        """Our side is committed first; an audit append that fails is logged and never undoes
        it (a Follow-up names the retry)."""
        try:
            await self.audit(scope, user, action, target, changes)
        except Exception as exc:
            log.warning("audit of %s failed (%s)", action, type(exc).__name__)

    async def reconcile_storage(self) -> None:
        """D9: the storage read every 5 minutes, for every event with alerts or live."""
        now = self.clock()
        for tenant in sorted({*await self.store.alert_tenants(), *await self.others.live()}):
            read = await self.others.storage(tenant)
            if read is None:
                continue
            mark = storage_mark(await self.settings(tenant))
            was = (await self.store.facts(tenant)).get("storage")
            fact = storage_fact(was, read[0], read[1], mark, now)
            if was is None and fact.ok:
                continue  # nothing to say about a roomy event it never warned
            await self.store.put_fact(tenant, fact)

    async def sweep(self) -> int:
        return await self.store.sweep_platform(self.clock() - RETENTION)
