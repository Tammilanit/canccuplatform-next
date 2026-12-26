"""The alert engine's rules, pure: canccumanager's debounce (`state.ts`) and incident rules
(`alerts.ts`, its tests the spec), ported to incidents with the step 10 plan's changes.

One incident per subject runs from the moment the subject is confirmed not ok (after its kind's
delay) until it holds ok again (30 s; 5 min while it keeps changing). Ack stops the reminders and
the first ack stands (U5, E12); a mute keeps everything but delivery and ends by itself (U6, U7),
and a mute that ends while not ok reminds at once (E14). Four changes in ten minutes is "keeps
changing", said once (E4); a part answering with a new version waits three minutes (E5); a
subject folded into a cause or a zone closes as joined (E6, O8).

Delivery is the bot's (the next ticket): every event says whether to `deliver` it, which is the
alert window (alert_window.py), no mute and no deploy grace (a told incident's recovery
ignores the grace). Outside it an incident is kept and marked not sent; when it may be delivered
later while still open, one reminder with `first` is its one message, never one per missed
reminder; one that opened and closed outside sends nothing.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta
from typing import Any

from .alert_kinds import KINDS, back_title, words


@dataclass(frozen=True)
class Debounced:
    current: str
    pending: str | None
    count: int
    change: tuple[str, str] | None = None


def next_state(
    current: str | None, pending: str | None, count: int, observed: str, needed: int
) -> Debounced:
    """A status becomes current only after `needed` checks in a row agree; one blip changes
    nothing, and an A-B-A flicker never does (state.test.ts with `needed` 2; D2 A: 3)."""
    if current is None:
        return Debounced(observed, None, 0)
    if observed == current:
        return Debounced(current, None, 0)
    seen = count + 1 if observed == pending else 1
    if seen >= needed:
        return Debounced(observed, None, 0, (current, observed))
    return Debounced(current, observed, seen)


@dataclass(frozen=True)
class Fact:
    """What a subject is now, confirmed: ok, or not ok as `kind`, since when."""

    subject: str
    ok: bool
    since: datetime
    kind: str | None = None
    name: str = ""
    flips: tuple[datetime, ...] = ()  # when it changed between ok and not ok, newest last
    folded_into: str | None = None  # the cause or zone incident that speaks for it
    parts: tuple[str, ...] = ()  # what a cause or a zone takes with it
    zone: str | None = None
    detail: str = ""


@dataclass(frozen=True)
class Mute:
    until: datetime
    by: str | None  # None once that person was deleted (#1529)
    note: str | None = None


@dataclass(frozen=True)
class Incident:
    id: str
    subject: str
    kind: str
    state: str
    name: str
    audience: str  # platform | event
    opened_at: datetime
    closed_at: datetime | None = None
    acked_at: datetime | None = None
    acked_by: str | None = None
    ack_note: str | None = None
    keeps_changing: bool = False
    told_at: datetime | None = None  # first delivered; None: "not sent: outside the window"
    last_told_at: datetime | None = None
    reminders: int = 0
    muted_until: datetime | None = None
    parts: tuple[str, ...] = ()
    zone: str | None = None
    detail: str = ""
    timeline: tuple[dict[str, Any], ...] = ()
    # Its `admin.alert.*` envelopes committed with it and not yet on the bus (the engine's
    # outbox): sent again each round until the bus takes them, the same id each time.
    outbox: tuple[dict[str, Any], ...] = ()
    # Saves so far: the store writes over only the save it was read at (AlertStore.save), so an
    # engine round never undoes a person's ack, nor an ack a close.
    rev: int = 0

    def title(self) -> str:
        return words(
            self.kind, self.name, subject=self.subject, parts=self.parts, detail=self.detail
        ).title

    def back_title(self) -> str:
        return back_title(self.kind, self.name, subject=self.subject, parts=self.parts)

    def noted(self, at: datetime, what: str, **extra: Any) -> Incident:
        entry = {"at": at.isoformat(), "what": what} | {k: v for k, v in extra.items() if v}
        return replace(self, timeline=(*self.timeline, entry))


@dataclass(frozen=True)
class Timing:
    recover_s: int = 30
    reminder_s: int = 1800
    changes_for_flapping: int = 4
    flapping_window_s: int = 600
    flapping_hold_s: int = 300
    delays: Mapping[str, int] = field(default_factory=dict)  # per kind, else the kind's own
    kinds_off: frozenset[str] = frozenset()

    def delay(self, kind: str) -> int:
        return self.delays.get(kind, KINDS[kind].delay_s)


@dataclass(frozen=True)
class Context:
    now: datetime
    audience: str
    in_window: bool
    mutes: Mapping[str, Mute]  # active mutes by subject
    grace: Mapping[str, datetime]  # deploy grace by subject: until when


@dataclass(frozen=True)
class Outcome:
    incident: Incident
    event: str | None = None
    data: dict[str, Any] = field(default_factory=dict)


def event_data(inc: Incident, in_window: bool, deliver: bool, **extra: Any) -> dict[str, Any]:
    """Every `admin.alert.*` event's data: ids and words, never secrets or log lines (D3)."""
    return {
        "id": inc.id,
        "kind": inc.kind,
        "subject": inc.subject,
        "state": "keeps_changing" if inc.keeps_changing else inc.state,
        "title": inc.title(),
        "audience": inc.audience,
        "in_window": in_window,
        "deliver": deliver,
        "told": inc.told_at is not None,
    } | extra


def _deliverable(inc: Incident, ctx: Context, *, graced: bool = True) -> bool:
    until = ctx.grace.get(inc.subject) if graced else None
    return (
        ctx.in_window
        and inc.subject not in ctx.mutes
        and inc.muted_until is None
        and (until is None or ctx.now >= until)
    )


def _flapping(fact: Fact, ctx: Context, timing: Timing, after: datetime | None = None) -> bool:
    window = timedelta(seconds=timing.flapping_window_s)
    recent = (t for t in fact.flips if ctx.now - t <= window and (after is None or t > after))
    return sum(1 for _ in recent) >= timing.changes_for_flapping


def _held_at(inc: Incident) -> datetime | None:
    """When it last held after keeping changing: the flips before it were said once already
    (E4), so they never make it "keeps changing" again."""
    for entry in reversed(inc.timeline):
        if entry["what"] == "holds":
            return datetime.fromisoformat(entry["at"])
    return None


def _held(fact: Fact, ctx: Context, seconds: int) -> bool:
    return ctx.now - fact.since >= timedelta(seconds=seconds)


def _told(inc: Incident, now: datetime) -> Incident:
    return replace(inc, told_at=inc.told_at or now, last_told_at=now)


def _close(inc: Incident, ctx: Context, what: str, **extra: Any) -> Incident:
    return replace(inc, closed_at=ctx.now).noted(ctx.now, what, **extra)


def _advance(inc: Incident, fact: Fact | None, ctx: Context, timing: Timing) -> list[Outcome]:
    now = ctx.now
    if fact is not None and fact.folded_into:
        inc = _close(inc, ctx, "joined", into=fact.folded_into)
        deliver = inc.told_at is not None and _deliverable(inc, ctx)
        data = event_data(inc, ctx.in_window, deliver, joined=fact.folded_into)
        return [Outcome(inc, "admin.alert.changed", data | {"state": "joined"})]
    out: list[Outcome] = []
    ok = fact is None or fact.ok
    if inc.muted_until is not None and inc.subject not in ctx.mutes:
        inc = replace(inc, muted_until=None).noted(now, "mute_ended")
        if not ok and _remindable(inc, ctx, timing) and inc.told_at is not None:
            inc = replace(_told(inc, now), reminders=inc.reminders + 1).noted(now, "reminded")
            data = event_data(inc, True, True, since=inc.opened_at.isoformat())
            extra = {"number": inc.reminders, "first": False, "mute_ended": True}
            return [Outcome(inc, "admin.alert.reminded", data | extra)]
        # A kind switched off will never say it, so the ended mute is saved now, or the incident
        # would keep showing it. Any other incident that cannot be told yet (deploy grace,
        # outside the window) keeps it unsaved: the next tick finds the ended mute again and
        # says it (E14) once the incident can be told.
        if inc.kind in timing.kinds_off:
            out.append(Outcome(inc))
    flapping = fact is not None and _flapping(fact, ctx, timing, _held_at(inc))
    if flapping and not inc.keeps_changing:
        inc = replace(inc, keeps_changing=True).noted(now, "keeps_changing")
        out.append(Outcome(inc, "admin.alert.changed", _change(inc, ctx)))
        return out
    if inc.keeps_changing and fact is not None:
        if not _held(fact, ctx, timing.flapping_hold_s):
            return out
        if not fact.ok:
            inc = replace(inc, keeps_changing=False, state=_state(fact)).noted(now, "holds")
            return [Outcome(inc, "admin.alert.changed", _change(inc, ctx))]
    if ok:
        if fact is None or _held(fact, ctx, timing.recover_s) or inc.keeps_changing:
            seconds = int((now - inc.opened_at).total_seconds())
            # A part told down comes back with a new version more often than not, and that
            # starts its grace: the grace must not keep its "is back", or the post goes on
            # saying it is down (#1591). The window and a mute still hold it.
            deliver = inc.told_at is not None and _deliverable(inc, ctx, graced=False)
            inc = _close(inc, ctx, "recovered")
            data = event_data(inc, ctx.in_window, deliver, down_seconds=seconds)
            data["title"] = inc.back_title()
            out.append(Outcome(inc, "admin.alert.recovered", data))
        return out
    assert fact is not None and fact.kind is not None
    if fact.kind != inc.kind or _state(fact) != inc.state:
        inc = replace(inc, kind=fact.kind, state=_state(fact), detail=fact.detail)
        inc = inc.noted(now, "changed", state=inc.state)
        out.append(Outcome(inc, "admin.alert.changed", _change(inc, ctx)))
    if fact.parts != inc.parts:
        # A cause or a zone losing or gaining a member: its next message counts them anew; the
        # change is no message of its own, so screens flickering in a dark zone say nothing.
        inc = replace(inc, parts=fact.parts)
        out.append(Outcome(inc))
    if fact.detail != inc.detail:
        # The latest number or error code ("98% full"), never a message of its own.
        inc = replace(inc, detail=fact.detail)
        out.append(Outcome(inc))
    # A kind the event's settings switched off opens nothing, and its open incident reminds no
    # more; its recovery is still said, as its start was.
    if not _remindable(inc, ctx, timing):
        return out
    if inc.told_at is None:
        inc = replace(_told(inc, now), reminders=inc.reminders + 1).noted(now, "told")
        data = event_data(inc, True, True, since=inc.opened_at.isoformat(), told=False)
        out.append(Outcome(inc, "admin.alert.reminded", data | _reminder(inc, first=True)))
    elif inc.acked_at is None and inc.last_told_at is not None:
        if now - inc.last_told_at >= timedelta(seconds=timing.reminder_s):
            inc = replace(_told(inc, now), reminders=inc.reminders + 1).noted(now, "reminded")
            data = event_data(inc, True, True, since=inc.opened_at.isoformat())
            out.append(Outcome(inc, "admin.alert.reminded", data | _reminder(inc, first=False)))
    return out


def _remindable(inc: Incident, ctx: Context, timing: Timing) -> bool:
    return _deliverable(inc, ctx) and inc.kind not in timing.kinds_off


def _reminder(inc: Incident, *, first: bool) -> dict[str, Any]:
    return {"number": inc.reminders, "first": first, "mute_ended": False}


def _state(fact: Fact) -> str:
    return KINDS[fact.kind].state if fact.kind else "down"


def _change(inc: Incident, ctx: Context) -> dict[str, Any]:
    deliver = inc.told_at is not None and _deliverable(inc, ctx)
    return event_data(inc, ctx.in_window, deliver)


def _open(fact: Fact, ctx: Context, timing: Timing, new_id: Callable[[], str]) -> Outcome:
    assert fact.kind is not None
    inc = Incident(
        new_id(),
        fact.subject,
        fact.kind,
        _state(fact),
        fact.name,
        ctx.audience,
        ctx.now,
        keeps_changing=_flapping(fact, ctx, timing),
        parts=fact.parts,
        zone=fact.zone,
        detail=fact.detail,
        muted_until=ctx.mutes[fact.subject].until if fact.subject in ctx.mutes else None,
    ).noted(ctx.now, "opened")
    deliver = _deliverable(inc, ctx)
    inc = _told(inc, ctx.now) if deliver else inc.noted(ctx.now, "not_sent")
    data = event_data(inc, ctx.in_window, deliver, since=ctx.now.isoformat(), told=False)
    return Outcome(inc, "admin.alert.opened", data | {"keeps_changing": inc.keeps_changing})


def step(
    facts: Mapping[str, Fact],
    open_incidents: Mapping[str, Incident],
    ctx: Context,
    timing: Timing,
    new_id: Callable[[], str],
) -> list[Outcome]:
    """One tick of one audience: what changes, and the events it emits, in order."""
    out: list[Outcome] = []
    for subject, inc in open_incidents.items():
        out += _advance(inc, facts.get(subject), ctx, timing)
    for subject, fact in facts.items():
        if fact.ok or fact.folded_into or fact.kind is None or subject in open_incidents:
            continue
        if fact.kind in timing.kinds_off or not _held(fact, ctx, timing.delay(fact.kind)):
            continue
        out.append(_open(fact, ctx, timing, new_id))
    return out


def ack(
    inc: Incident, user_id: str, note: str | None, now: datetime, in_window: bool
) -> tuple[Incident, dict[str, Any] | None]:
    """The first ack stands; acking a closed incident changes nothing (E12)."""
    if inc.closed_at is not None or inc.acked_at is not None:
        return inc, None
    inc = replace(inc, acked_at=now, acked_by=user_id, ack_note=note)
    inc = inc.noted(now, "acked", actor_user_id=user_id, note=note)
    deliver = inc.told_at is not None and in_window
    return inc, event_data(inc, in_window, deliver, actor_user_id=user_id, note=note)


def mute(
    inc: Incident,
    until: datetime | None,
    user_id: str,
    note: str | None,
    now: datetime,
    in_window: bool,
) -> tuple[Incident, dict[str, Any]]:
    """Mute the incident's subject until `until`, or end its mute (`None`)."""
    what = "muted" if until else "unmuted"
    inc = replace(inc, muted_until=until).noted(
        now, what, actor_user_id=user_id, note=note, until=until.isoformat() if until else None
    )
    deliver = inc.told_at is not None and in_window
    data = event_data(inc, in_window, deliver, actor_user_id=user_id, note=note)
    return inc, data | {"until": until.isoformat() if until else None}
