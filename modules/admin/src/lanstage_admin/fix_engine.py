"""The auto-fix engine (#1304, D11, E7): every round, on the container that holds the alert
engine's lease (alert_lease.py), the three rules (fix_rules.py) look at the facts the alert
engine already keeps (a stuck screen, the bot offline, a part down) and act through the typed
actions (fix_clients.py). It runs outside the alert window too: the window holds only the
delivery of the "gave up" and "blocked" alerts, which are the alert engine's incidents of kind
`fix_gave_up` and `fix_blocked` on the subject `fix:<subject>`, from the tracks kept here
(`facts`). Every try, block and give-up is a row of the fix log and an entry on the subject's
open incident's timeline."""

from __future__ import annotations

import logging
from collections.abc import Callable, Mapping
from dataclasses import replace
from datetime import datetime, timedelta

from lanstage_kit import KitError, new_id

from .alert_engine import AlertEngine
from .alert_rules import Fact
from .alert_store import Scope
from .fix_clients import FixClients
from .fix_guard import LiveWork, clear, live_work, said
from .fix_rules import RULES, WINDOW, Rule, Track, step
from .fix_store import FixRow, FixStore, switch_on
from .health import RENDER_PART

log = logging.getLogger("lanstage.admin")
ACTION_WORDS = {
    "restart": "Restart",
    "reload": "Reload",
    "identify": "Identify",
    "reconnect": "Reconnect",
}
# Health parts that are no part of the sidecar's (contracts/ops.md, Parts): admin, and screen's
# render pool, which screen's health reports but which carries no `lanstage.part` label.
NOT_OPS_PARTS = frozenset({"admin", RENDER_PART})
SHARED_DEPS = ("postgres:", "valkey:")  # a part down because of these waits for them
# A try still `running` after this was left by an admin that died before its finish (a restart
# takes 40 s at most, fix_clients.RESTART_TIMEOUT_S): the round closes it as failed.
STALE_AFTER = timedelta(minutes=5)
UNEXPECTED = "an unexpected error"
Triggers = dict[str, tuple[str, bool]]  # subject: (its name, whether the rule's trigger holds)


class FixEngine:
    def __init__(
        self,
        store: FixStore,
        alerts: AlertEngine,
        clients: FixClients,
        clock: Callable[[], datetime],
    ) -> None:
        self.store = store
        self.alerts = alerts
        self.clients = clients
        self.clock = clock
        self._work: dict[str | None, list[LiveWork]] = {}

    async def facts(self, scope: Scope) -> Mapping[str, Fact]:
        """The alert engine's extra facts: a subject whose fix gave up or waits."""
        out = {}
        for (_rule, subject), t in (await self.store.tracks(scope)).items():
            fix = f"fix:{subject}"
            if t.gave_up_at is not None:
                out[fix] = Fact(fix, False, t.gave_up_at, "fix_gave_up", t.name)
            elif t.waiting and t.blocked_at is not None:
                out[fix] = Fact(fix, False, t.blocked_at, "fix_blocked", t.name)
        return out

    async def tick(self) -> None:
        now = self.clock()
        self._work = {}  # what runs live, read once a round and only when a guard asks
        switches = await self.store.switches()
        try:
            await self.store.close_stale(None, now - STALE_AFTER)
            if self.alerts.parts.checked and self.clients.has("ops"):
                rule = RULES["restart_down_part"]
                await self._round(None, rule, self._parts(switches, rule), now)
        except Exception:
            # The platform's trouble never holds the events' fixes.
            log.exception("fixes of the platform failed")
        live = await self.alerts.others.live()
        for tenant in sorted({*await self.alerts.store.alert_tenants(), *live}):
            try:
                await self.store.close_stale(tenant, now - STALE_AFTER)
                facts = await self.alerts.store.facts(tenant)
                for rule in (RULES["reload_stuck_screen"], RULES["reconnect_bot"]):
                    on = switch_on(switches, rule.key)
                    triggers = _event_triggers(rule, facts) if on else {}
                    await self._round(tenant, rule, triggers, now)
            except Exception:
                # One event's trouble never holds the others' fixes.
                log.exception("fixes of an event failed", extra={"tenant": tenant})

    def _parts(self, switches: dict[str, bool], rule: Rule) -> Triggers:
        out: Triggers = {}
        for subject, fact in self.alerts.parts.facts.items():
            part = subject.removeprefix("part:")
            if part in NOT_OPS_PARTS or not switch_on(switches, rule.key, part):
                continue
            down = fact.kind == "part_down" and not any(d in fact.detail for d in SHARED_DEPS)
            out[subject] = (fact.name, down)
        return out

    async def _round(self, scope: Scope, rule: Rule, triggers: Triggers, now: datetime) -> None:
        tracks = {s: t for (r, s), t in (await self.store.tracks(scope)).items() if r == rule.key}
        if not tracks and not any(on for _, on in triggers.values()):
            return
        mutes = await self.alerts.store.mutes(scope, now)
        for subject in sorted(set(triggers) | set(tracks)):
            track = tracks.get(subject, Track())
            name, triggered = triggers.get(subject, (track.name, False))
            if not triggered and track == Track():
                continue
            guard_clear = True
            # Restarting a down part drops nothing its outage has not (fix_guard): its own read
            # is left out of its guard.
            skip = subject.removeprefix("part:") if rule.action == "restart" else None
            if rule.guarded and triggered:
                guard_clear = clear(await self.live(skip))
            runs = await self.store.runs(scope, rule.key, subject, now - WINDOW)
            out = step(
                rule,
                replace(track, name=name),
                now=now,
                triggered=triggered,
                muted=subject in mutes,
                runs=runs,
                guard_clear=guard_clear,
            )
            if out.track != track:
                await self.store.save_track(scope, rule.key, subject, out.track)
            if out.do == "run":
                await self._try(scope, rule, subject, name, now, out.track)
            elif out.do in ("gave_up", "blocked"):
                detail = (
                    f"after {rule.max_tries} tries"
                    if out.do == "gave_up"
                    else said(await self.live(skip))
                )
                row = FixRow(new_id(), now, subject, name, rule.action, out.do, rule.key)
                await self.store.add(scope, replace(row, detail=detail))
                await self.alerts.note(scope, subject, f"fix_{out.do}", detail)

    async def live(self, skip: str | None = None) -> list[LiveWork]:
        if skip not in self._work:
            self._work[skip] = await live_work(self.alerts.others, self.clients, skip)
        return self._work[skip]

    async def _try(
        self, scope: Scope, rule: Rule, subject: str, name: str, now: datetime, track: Track
    ) -> None:
        row = FixRow(new_id(), now, subject, name, rule.action, "running", rule.key)
        await self.store.add(scope, row)
        try:
            detail, result = await self._act(scope, rule, subject), "done"
        except KitError as exc:
            detail, result = exc.message, "failed"
            if exc.code == "shared_client":
                # Not this event's to reconnect (contracts/bot.md, Reconnect): no more tries,
                # and no alert, until it is back.
                await self.store.save_track(scope, rule.key, subject, replace(track, idle=True))
        except Exception:
            # Anything else (a module answering 200 without JSON) fails the try too: the row
            # committed as `running` is finished here, never left running.
            log.exception("an auto-fix failed", extra={"rule": rule.key})
            detail, result = UNEXPECTED, "failed"
        await self.store.finish(scope, row.id, result, detail)
        await self.alerts.note(scope, subject, "fix_ran", f"{ACTION_WORDS[rule.action]}: {detail}")

    async def _act(self, scope: Scope, rule: Rule, subject: str) -> str:
        if rule.action == "restart":
            done = await self.clients.restart(subject.removeprefix("part:"))
            return f"{done.get('state') or 'restarted'}"
        if rule.action == "reload" and scope is not None:
            await self.clients.screen_command(
                scope, subject.removeprefix("screen:"), "reload", None
            )
            return "sent to the screen"
        if rule.action == "reconnect" and scope is not None:
            await self.clients.reconnect(scope)
            return "asked the bot"
        raise KitError("no such fix", status=400, code="invalid_request")


def _event_triggers(rule: Rule, facts: Mapping[str, Fact]) -> Triggers:
    out: Triggers = {}
    for subject, fact in facts.items():
        if rule.key == "reload_stuck_screen" and subject.startswith("screen:"):
            out[subject] = (fact.name, not fact.ok and fact.kind == "screen_stuck")
        elif rule.key == "reconnect_bot" and subject == "bot":
            # A refused token is never retried in a loop: Discord blocks an address that keeps
            # failing (bot.md); the incident asks a person for a new token instead.
            refused = fact.detail == "token_invalid"
            out[subject] = (fact.name, not fact.ok and fact.kind == "bot_offline" and not refused)
    return out
