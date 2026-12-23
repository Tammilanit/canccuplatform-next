"""How the engine learns what is wrong (D9): the parts from admin's own checks, an event's screens
and bot from their events, its storage from a read every 5 minutes. Each becomes a Fact.

An event's facts are kept in Postgres: an event arrives once, at whichever admin container reads
it, and the engine (the lease holder) reads them back. The parts' facts live in the engine: they
are checked again every 10 seconds, so a new engine confirms them afresh within 30 seconds.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Collection, Mapping
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta
from typing import Protocol

from lanstage_kit import Event

from .alert_rules import Debounced, Fact, next_state
from .alert_store import AlertStore
from .health import Check
from .pages import part_name

CONFIRM_CHECKS = 3  # D2 A: 30 s at one check every 10 s, for trouble and for recovery
GRACE = timedelta(minutes=3)  # E5
FLIPS_KEPT = timedelta(minutes=10)
ZONE_SCREENS = 3  # O8: this many dark screens of one zone are one incident
# Shared services whose failure takes parts with it (E6): one incident names the cause.
CAUSES = {"postgres": "Postgres", "valkey": "Valkey"}
BOT_READY = frozenset({"ready", "rate_limited"})  # contracts/bot.md: rate limited still follows

ZoneNames = Callable[[str], Awaitable[dict[str, str]]]
# The parts an event can switch off whose facts come here, by subject (a fix's `fix:<subject>` as
# its subject's): #745, #1383.
SUBJECT_PARTS = {"screen": "screen", "zone": "screen", "bot": "bot"}


def part_of(subject: str) -> str | None:
    """The switchable part a fact or incident belongs to; None for one no switch reaches."""
    return SUBJECT_PARTS.get(subject.removeprefix("fix:").partition(":")[0])


def showing[T](found: Mapping[str, T], off: Collection[str]) -> dict[str, T]:
    """`found` without the subjects of parts switched off for the event. Their facts stay stored
    and their incidents open, hidden: on again, what still holds shows again and the rest closes."""
    return {s: v for s, v in found.items() if part_of(s) not in off}


def changed(was: Fact | None, now: Fact) -> Fact:
    """`now`, carrying `was`'s flips (plus one if ok changed), the last ten minutes only."""
    flips = tuple(t for t in (was.flips if was else ()) if now.since - t <= FLIPS_KEPT)
    if was is not None and was.ok != now.ok:
        flips = (*flips, now.since)
    elif was is not None and was.ok == now.ok and was.kind == now.kind:
        now = replace(now, since=was.since)  # the same state again: it holds since then
    return replace(now, flips=flips)


async def on_event(event: Event, store: AlertStore, zone_names: ZoneNames) -> None:
    """A screen's or the bot's event becomes the event's fact (contracts/admin.md, Alerts)."""
    tenant, data = event.tenant, event.data
    if tenant is None:
        return
    at = datetime.fromisoformat(event.time.replace("Z", "+00:00"))
    if event.type.startswith("screen.device."):
        device, zone = str(data.get("device_id", "")), str(data.get("zone_key") or "")
        if not device:
            return
        subject = f"screen:{device}"
        was = (await store.facts(tenant)).get(subject)
        if event.type in ("screen.device.revoked", "screen.device.released"):
            # No longer one of this event's screens: nothing of it is left to be dark or stuck,
            # and no `.online` will ever come to close its incident.
            await store.drop_fact(tenant, subject)
            return
        if event.type == "screen.device.assigned":
            await _reassigned(tenant, store, zone_names, was, zone, bool(data.get("mirror_of")))
            return
        if event.type == "screen.device.offline":
            kind: str | None = "screen_dark"
        elif event.type == "screen.device.online":
            kind = None
        elif event.type == "screen.device.playing_changed":
            if was is not None and was.kind == "screen_dark":
                return  # a dark screen's last word; it is dark, not stuck
            kind = "screen_stuck" if data.get("now_playing") is None else None
        else:
            return
        name = await _screen_name(tenant, zone_names, device, zone)
        fact = Fact(subject, kind is None, at, kind, name, zone=zone or None)
        await store.put_fact(tenant, changed(was, fact))
    elif event.type == "bot.client.changed":
        status = str(data.get("status", ""))
        ok = status in BOT_READY
        since = datetime.fromisoformat(str(data.get("since") or event.time).replace("Z", "+00:00"))
        detail = str(data.get("error_code") or "")
        fact = Fact(
            "bot", ok, since, None if ok else "bot_offline", "The Discord bot", detail=detail
        )
        await store.put_fact(tenant, changed((await store.facts(tenant)).get("bot"), fact))


async def _screen_name(tenant: str, zone_names: ZoneNames, device: str, zone: str) -> str:
    zone_name = (await zone_names(tenant)).get(zone, zone or "no zone")
    return f"Screen {device[:6]} in {zone_name}"


async def _reassigned(
    tenant: str,
    store: AlertStore,
    zone_names: ZoneNames,
    was: Fact | None,
    zone: str,
    mirrors: bool,
) -> None:
    """A screen in another zone counts toward that zone (O8); one unassigned shows nothing, so
    its fact goes and its incident closes. Its state is unchanged, so `since` and flips stay."""
    if was is None:
        return
    if not zone and not mirrors:
        await store.drop_fact(tenant, was.subject)
        return
    device = was.subject.removeprefix("screen:")
    name = await _screen_name(tenant, zone_names, device, zone)
    await store.put_fact(tenant, replace(was, zone=zone or None, name=name))


def storage_fact(was: Fact | None, used: int, quota: int, mark: int, now: datetime) -> Fact:
    percent = round(used * 100 / quota) if quota > 0 else 0
    full = percent >= mark
    kind = "storage_nearly_full" if full else None
    return changed(was, Fact("storage", not full, now, kind, "Storage", detail=str(percent)))


def fold_zones(facts: Mapping[str, Fact], open_subjects: Collection[str] = ()) -> dict[str, Fact]:
    """O8: three or more dark screens of one zone become one fact for the zone. A zone whose
    incident is open stays one fact until its last screen is back: one screen back is no "back"
    for the zone, and no alert of its own for each screen still dark."""
    dark: dict[str, list[Fact]] = {}
    for fact in facts.values():
        if fact.kind == "screen_dark" and not fact.ok and fact.zone:
            dark.setdefault(fact.zone, []).append(fact)
    out = dict(facts)
    for zone, screens in dark.items():
        subject = f"zone:{zone}"
        if len(screens) < ZONE_SCREENS and subject not in open_subjects:
            continue
        zone_name = screens[0].name.partition(" in ")[2] or zone
        for screen in screens:
            out[screen.subject] = replace(screen, folded_into=subject)
        out[subject] = Fact(
            subject,
            False,
            max(s.since for s in screens),
            "screen_dark",
            zone_name,
            parts=tuple(sorted(s.name.partition(" in ")[0] for s in screens)),
            zone=zone,
        )
    return out


@dataclass
class PartWatch:
    """The parts' debounce and facts, in the engine's memory (see the module's note)."""

    debounce: dict[str, Debounced] = field(default_factory=dict)
    facts: dict[str, Fact] = field(default_factory=dict)
    versions: dict[str, str] = field(default_factory=dict)
    grace: dict[str, datetime] = field(default_factory=dict)
    checked: bool = False  # until the first check it knows nothing of the parts
    last_at: datetime | None = None

    def observe(self, check: Check) -> None:
        # The engine's rounds and the health loop's run apart, so two rounds may hand in one
        # check: it is still one of the 3 in a row (contracts/admin.md).
        if check.at == self.last_at:
            return
        self.last_at = check.at
        self.checked = True
        for part in check.parts:
            subject = f"part:{part.key}"
            # A part first seen is taken as ok, so its first trouble needs 3 checks too: a new
            # engine (a deploy restarting admin beside the part) never says it is down from one.
            held = self.debounce.get(part.key) or Debounced("ok", None, 0)
            result = next_state(held.current, held.pending, held.count, part.status, CONFIRM_CHECKS)
            self.debounce[part.key] = result
            was_version = self.versions.get(part.key)
            if part.version and was_version and part.version != was_version:
                self.grace[subject] = check.at + GRACE
            if part.version:
                self.versions[part.key] = part.version
            status = result.current
            kind = {"down": "part_down", "degraded": "part_slow"}.get(status)
            was = self.facts.get(subject)
            # Until another status is confirmed the part says what it said in it: a down part's
            # first ok check must not take it out of its cause (its new detail names none).
            detail = part.detail if part.status == status or was is None else was.detail
            fact = Fact(subject, kind is None, check.at, kind, part_name(part.key), detail=detail)
            self.facts[subject] = changed(was, fact)
        for subject in [s for s, until in self.grace.items() if until <= check.at]:
            del self.grace[subject]

    def folded(self, open_subjects: Collection[str] = ()) -> dict[str, Fact]:
        """E6: parts down on the same shared service become one fact for the cause; while its
        incident is open, until its last part is back (as a zone's, `fold_zones`)."""
        out = dict(self.facts)
        for check_name, cause_name in CAUSES.items():
            taken = [
                f
                for f in self.facts.values()
                if f.kind == "part_down" and f"{check_name}:" in f.detail
            ]
            subject = f"cause:{check_name}"
            if not taken or (len(taken) < 2 and subject not in open_subjects):
                continue
            for fact in taken:
                out[fact.subject] = replace(fact, folded_into=subject)
            out[subject] = Fact(
                subject,
                False,
                min(f.since for f in taken),
                "part_down",
                cause_name,
                parts=tuple(sorted(f.name for f in taken)),
            )
        return out


class Forgets(Protocol):
    async def forget_tenant(self, tenant: str) -> None: ...


async def on_tenants_event(event: Event, store: Forgets) -> None:
    """A deleted event takes its incidents, facts and mutes with it (D8, contracts/tenants.md),
    and its fixes (the fix store, #1304)."""
    if event.type == "tenants.tenant.deleted":
        tenant = event.data.get("tenant_id") or event.tenant
        if isinstance(tenant, str) and tenant:
            await store.forget_tenant(tenant)
