"""The alert engine (O2: in admin, beside the health checks): every 10 seconds, on the one container
that holds the lease (alert_lease.py, E15), it steps the platform and every event with facts or
incidents through the rules (alert_rules.py), keeps what changed in Postgres and emits the
`admin.alert.*` events: an event's on its stream, the platform's on admin's platform stream (D3).

Ack, mute and unmute come from people (the API) on any container; each is audited (O4).

Each event is committed with its incident first (`Incident.outbox`) and sent after; what the bus
refuses goes out on a later round, by the same id, which subscribers drop when repeated. An audit
entry is appended before the change commits, and a change the audit log refuses is not made, as
every module's audited changes (contracts/tenants.md, Audit log).
"""

from __future__ import annotations

import json
import logging
from collections.abc import Awaitable, Callable, Collection, Mapping
from dataclasses import replace
from datetime import datetime, time, timedelta
from functools import partial
from typing import Any, Protocol
from zoneinfo import ZoneInfo

from lanstage_kit import Bus, KitError, new_id
from lanstage_kit.envelope import parse_envelope

from .alert_clients import LiveEvent
from .alert_delivery import Delivery, DeliveryStore, MemoryDeliveryStore
from .alert_facts import PartWatch, fold_zones, showing, storage_fact
from .alert_rules import Context, Fact, Incident, Mute, Outcome, Timing, ack, mute, step
from .alert_settings import storage_mark, timing_of
from .alert_store import AlertStore, Scope
from .alert_webhook import Fallback
from .alert_webhook_store import MemoryWebhookStore, Webhooks
from .alert_where import Purposes
from .alert_window import event_window, platform_window
from .health import Check

log = logging.getLogger("lanstage.admin")
RETENTION = timedelta(days=90)  # D8: the platform's health history
MUTE_CHOICES = ("15m", "1h", "until_0600", "event_end")  # U6 A: never forever
EVENT_VERSION = 1
TRIES = 3  # a person's ack or mute against engine rounds saving the same incident meanwhile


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
Extra = Callable[[Scope], Awaitable[Mapping[str, Fact]]]
"""More facts of a scope from another source: the fixes' "gave up" and "blocked" (#1304)."""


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


class AuditRefused(KitError):
    def __init__(self) -> None:
        super().__init__(
            "the audit log did not answer; nothing was changed",
            status=503,
            code="tenants_unavailable",
        )


Fold = Callable[[set[str]], Mapping[str, Fact]]
"""The scope's facts, with a cause or a zone whose incident is open (the subjects given) kept as
one until its last member is back."""


def not_found() -> KitError:
    return KitError("no such incident", status=404, code="not_found")


def busy() -> KitError:
    return KitError("the incident keeps changing; try again", status=409, code="version_conflict")


def closed() -> KitError:
    return KitError("the incident is closed: it is back", status=409, code="incident_closed")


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
        self.extra: Extra | None = None
        self.deliveries: DeliveryStore = MemoryDeliveryStore()
        self.fallback: Fallback | None = None
        """The webhook fallback (#1303): None until main.py gives it a webhook to post to."""
        self.webhooks = Webhooks(MemoryWebhookStore(), None)
        self.bot_purposes: Purposes | None = None
        """Alert settings' channel and role as the bot names them (alert_where.py); main.py's."""
        self.off: Callable[[str], Awaitable[Collection[str]]] | None = None
        """The parts switched off for an event (#745): app.py's, from the event's flags."""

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
            more = await self._extra(None)

            def platform(open_subjects: set[str]) -> Mapping[str, Fact]:
                return {**self.parts.folded(open_subjects), **more}

            await self._step(None, platform, Timing(), self.parts.grace, now)
        try:
            await self._flush(None)
        except Exception:
            # The platform's trouble never holds the events' alerts.
            log.exception("platform alerts failed")
        tenants = {*await self.store.alert_tenants(), *await self.others.live()}
        for tenant in sorted(tenants):
            try:
                timing = timing_of(await self.settings(tenant))
                off = await self._off(tenant)
                found = {**await self.store.facts(tenant), **await self._extra(tenant)}
                facts = showing(found, off)
                await self._step(tenant, partial(fold_zones, facts), timing, {}, now, off)
                await self._flush(tenant)
            except Exception:
                # One event's trouble never holds the others' alerts.
                log.exception("alerts of an event failed", extra={"tenant": tenant})

    async def _off(self, tenant: str) -> Collection[str]:
        """While the switches cannot be read nothing is off, as with no flag saved: an alert is
        never lost to a tenants module that does not answer."""
        try:
            return () if self.off is None else await self.off(tenant)
        except Exception:
            log.warning("module switches unread", extra={"tenant": tenant})
            return ()

    async def _extra(self, scope: Scope) -> Mapping[str, Fact]:
        return {} if self.extra is None else await self.extra(scope)

    async def note(
        self, scope: Scope, subject: str, what: str, fix: str, by: str | None = None
    ) -> None:
        """A fix's entry on the subject's open incident's timeline (#1304): "waited", "gave up"
        and each try are entries, never a change of the incident's state (legacy P4). None when
        no incident of that subject is open; another save meanwhile is tried again."""
        for _ in range(TRIES):
            inc = (await self.store.open_incidents(scope)).get(subject)
            if inc is None:
                return
            if await self.store.save(
                scope, [inc.noted(self.clock(), what, fix=fix, actor_user_id=by)]
            ):
                return

    async def _step(
        self,
        scope: Scope,
        fold: Fold,
        timing: Timing,
        grace: Mapping[str, datetime],
        now: datetime,
        off: Collection[str] = (),
    ) -> None:
        # An incident of a part switched off rests: no reminder, no "back" while it is off.
        open_incidents = showing(await self.store.open_incidents(scope), off)
        facts = fold(set(open_incidents))
        if not open_incidents and all(f.ok for f in facts.values()):
            return
        audience = "platform" if scope is None else "event"
        ctx = Context(
            now, audience, await self.in_window(scope), await self.store.mutes(scope, now), grace
        )
        outcomes = step(facts, open_incidents, ctx, timing, new_id)
        if outcomes:
            changed = self._with_events(scope, outcomes)
            saved = await self.store.save(scope, changed)
            if len(saved) < len(changed):
                # A person acked or muted one meanwhile: theirs stands, the next round steps it
                # again from there.
                log.info("an incident changed during the round; the next round steps it")

    def _with_events(self, scope: Scope, outcomes: list[Outcome]) -> list[Incident]:
        """Each changed incident once, as its last outcome left it, its new events queued after
        any still waiting, in the order the rules said them."""
        latest: dict[str, Incident] = {}
        events: dict[str, list[dict[str, Any]]] = {}
        for outcome in outcomes:
            latest[outcome.incident.id] = outcome.incident
            if outcome.event:
                queued = self._envelope(scope, outcome.event, outcome.data)
                events.setdefault(outcome.incident.id, []).append(queued)
        return [
            replace(inc, outbox=(*inc.outbox, *events.get(key, ()))) for key, inc in latest.items()
        ]

    def _envelope(self, scope: Scope, type_: str, data: dict[str, Any]) -> dict[str, Any]:
        if scope is None:
            event = self.bus.envelope(type_, data, version=EVENT_VERSION, platform=True)
        else:
            event = self.bus.envelope(type_, data, version=EVENT_VERSION, tenant=scope)
        body: dict[str, Any] = json.loads(event.to_json())
        return body

    async def _flush(self, scope: Scope) -> None:
        for inc in await self.store.pending(scope):
            await self._send(scope, inc)
        if self.fallback is not None:
            await self.fallback.round(scope)

    async def _send(self, scope: Scope, inc: Incident) -> None:
        """Send the incident's queued events in order; never raises, as its change is committed:
        what is left goes on the next round's `_flush`."""
        sent: list[str] = []
        try:
            # Kept before the bus has them, so the bot finds each one it claims (#1303).
            now = self.clock()
            deliver = [Delivery.of(q, now) for q in inc.outbox if q["data"].get("deliver")]
            if deliver:
                await self.deliveries.add(scope, deliver)
            for queued in inc.outbox:
                await self.bus.send(parse_envelope(json.dumps(queued)))
                sent.append(queued["id"])
        except Exception as exc:
            log.warning("alert event not sent yet (%s); next round", type(exc).__name__)
        try:
            if sent:
                await self.store.sent(scope, inc.id, sent)
        except Exception as exc:
            # Sent but still queued: the next round sends them again, and subscribers drop the
            # repeated ids.
            log.warning("alert events sent, not marked (%s)", type(exc).__name__)

    async def _queue(
        self, scope: Scope, inc: Incident, type_: str, data: dict[str, Any]
    ) -> Incident | None:
        """Commit `inc` with its event queued over the save it was read at, then send it
        (`_send`); None when another save came first."""
        inc = replace(inc, outbox=(*inc.outbox, self._envelope(scope, type_, data)))
        if inc.id not in await self.store.save(scope, [inc]):
            return None
        await self._send(scope, inc)
        return replace(inc, rev=inc.rev + 1)

    async def _open_incident(self, scope: Scope, incident_id: str) -> Incident:
        """The incident as it is now, for a person's change: none on a closed one."""
        found = await self.store.incident(scope, incident_id)
        if found is None:
            raise not_found()
        if found.closed_at is not None:
            raise closed()
        return found

    async def ack(self, scope: Scope, incident_id: str, user: str, note: str | None) -> Incident:
        audited = False
        for _ in range(TRIES):
            inc = await self._open_incident(scope, incident_id)
            inc, data = ack(inc, user, note, self.clock(), await self.in_window(scope))
            if data is None:
                return inc  # the first ack stands
            if not audited:
                await self._audited(scope, user, "admin.alert.acked", inc, {"acked": [None, True]})
                audited = True
            saved = await self._queue(scope, inc, "admin.alert.acked", data)
            if saved is not None:
                return saved
        raise busy()

    async def mute(
        self, scope: Scope, incident_id: str, until: datetime | None, user: str, note: str | None
    ) -> Incident:
        """Mute the incident's subject until `until` (U7: no alerts, reminders or auto-fix), or
        end its mute with `None`."""
        audited = False
        for _ in range(TRIES):
            inc = await self._open_incident(scope, incident_id)
            was = inc.muted_until
            if (
                until is None
                and was is None
                and inc.subject not in await self.store.mutes(scope, self.clock())
            ):
                return inc  # no mute to end: nothing to audit or say
            inc, data = mute(inc, until, user, note, self.clock(), await self.in_window(scope))
            if not audited:
                action = "admin.alert.muted" if until else "admin.alert.unmuted"
                changes = {"muted_until": [was.isoformat() if was else None, data["until"]]}
                await self._audited(scope, user, action, inc, changes)
                mute_row = Mute(until, user, note) if until else None
                await self.store.set_mute(scope, inc.subject, mute_row)
                audited = True
            saved = await self._queue(scope, inc, "admin.alert.muted", data)
            if saved is not None:
                return saved
        raise busy()

    async def _audited(
        self, scope: Scope, user: str, action: str, inc: Incident, changes: dict[str, list[Any]]
    ) -> None:
        changed = {k: {"old": old, "new": new} for k, (old, new) in changes.items()}
        await self.audited_change(scope, user, action, inc.id, changed)

    async def audited_change(
        self, scope: Scope, user: str, action: str, target: str, changes: dict[str, Any]
    ) -> None:
        """Append before the change commits; a refused append refuses the change (503)."""
        try:
            await self.audit(scope, user, action, target, changes)
        except Exception as exc:
            log.warning("audit of %s failed (%s)", action, type(exc).__name__)
            raise AuditRefused() from exc

    async def reconcile_storage(self) -> None:
        """D9: the storage read every 5 minutes, for every event with alerts or live."""
        now = self.clock()
        for tenant in sorted({*await self.store.alert_tenants(), *await self.others.live()}):
            try:
                await self._read_storage(tenant, now)
            except Exception:
                # One event's trouble never holds the others' read, as in `tick`.
                log.exception("storage read of an event failed", extra={"tenant": tenant})

    async def _read_storage(self, tenant: str, now: datetime) -> None:
        read = await self.others.storage(tenant)
        if read is None:
            return
        mark = storage_mark(await self.settings(tenant))
        was = (await self.store.facts(tenant)).get("storage")
        fact = storage_fact(was, read[0], read[1], mark, now)
        if was is None and fact.ok:
            return  # nothing to say about a roomy event it never warned
        await self.store.put_fact(tenant, fact)

    async def sweep(self) -> int:
        return await self.store.sweep_platform(self.clock() - RETENTION)
