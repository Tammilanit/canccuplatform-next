"""The typed actions people run (#1304, D11; contracts/admin.md, Fixes): a part's Restart and Logs
(the superadmin), a screen's Reload and Identify, an event's bot Reconnect, and the switches of
the auto-fix rules. No free-text command exists anywhere (legacy P13). Each has its right (checked
by its route), its guard and its audit entry, appended before the action (a refused append
refuses it, as every audited change, alert_engine.audited_change), and each is a row of the fix
log. Screen audits its own commands with the person (contracts/screen.md), so admin's log keeps
the row and the audit entry is Screen's."""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import replace
from typing import Any

from lanstage_kit import KitError, new_id

from .alert_store import Scope
from .fix_engine import ACTION_WORDS, NOT_OPS_PARTS, UNEXPECTED, FixEngine
from .fix_guard import LiveWork, live_work
from .fix_rules import RULES
from .fix_store import FixRow
from .health import Check
from .pages import part_name

log = logging.getLogger("lanstage.admin")


class ConfirmRequired(KitError):
    """A restart while events are live needs the part's name typed (E8 A)."""

    status = 409
    code = "confirm_required"

    def __init__(self, work: list[LiveWork]) -> None:
        super().__init__("an event is live: type the part's name to restart it")
        self.work = work


def work_json(work: list[LiveWork]) -> list[dict[str, Any]]:
    return [
        {"tenant_id": w.tenant_id, "name": w.name, "running": list(w.running), "unread": w.unread}
        for w in work
    ]


def confirmed(part: str, typed: str | None) -> bool:
    said = (typed or "").strip().lower()
    return said in {part.lower(), part_name(part).lower()}


class FixActions:
    def __init__(self, engine: FixEngine, checked: Callable[[], Check | None]) -> None:
        """`checked`: this container's latest health check (HealthWatch.latest). Every container
        checks for itself; the alert engine's facts are only the lease holder's."""
        self.engine = engine
        self.alerts = engine.alerts
        self.clients = engine.clients
        self._checked = checked

    def parts(self) -> set[str]:
        """The parts admin checks that the sidecar may touch; none without the sidecar
        (LANSTAGE_OPS_URL), whose every answer would be 503."""
        check = self._checked()
        if check is None or not self.clients.has("ops"):
            return set()
        return {p.key for p in check.parts} - NOT_OPS_PARTS

    def _part(self, part: str) -> str:
        if part not in self.parts():
            raise KitError("no part of this stack by that name", status=404, code="not_a_part")
        return part

    async def guard(self, part: str) -> list[LiveWork]:
        """Each live event and what runs there, read now (not the engine's round's)."""
        self._part(part)
        return await live_work(self.alerts.others, self.clients)

    async def restart(self, user: str, part: str, typed: str | None) -> FixRow:
        work = await self.guard(part)
        if work and not confirmed(part, typed):
            raise ConfirmRequired(work)
        live = {w.name: list(w.running) for w in work}
        await self.alerts.audited_change(
            None, user, "admin.fix.restart", part, {"part": part, "live": live}
        )
        return await self._run(None, user, f"part:{part}", part_name(part), "restart")

    async def logs(self, user: str, part: str) -> list[dict[str, Any]]:
        self._part(part)
        await self.alerts.audited_change(None, user, "admin.fix.logs", part, {"part": part})
        # A read changes nothing, so it is the audit's alone: the fix log lists fixes (frame 07 A).
        return await self.clients.logs(part)

    async def screen(self, tenant: str, user: str, device: str, command: str, name: str) -> FixRow:
        if command not in ("reload", "identify"):
            raise KitError("Reload or Identify", status=400, code="invalid_request")
        return await self._run(tenant, user, f"screen:{device}", name, command)

    async def reconnect(self, tenant: str, user: str) -> FixRow:
        await self.alerts.audited_change(tenant, user, "admin.fix.reconnect", "bot", {})
        return await self._run(tenant, user, "bot", "The Discord bot", "reconnect")

    async def _run(self, scope: Scope, user: str, subject: str, name: str, action: str) -> FixRow:
        now = self.alerts.clock()
        row = FixRow(new_id(), now, subject, name, action, "running", actor_user_id=user)
        await self.engine.store.add(scope, row)
        try:
            detail, result = await self._act(scope, subject, action, user), "done"
        except KitError as exc:
            detail, result = exc.message, "failed"
        except Exception:
            # The row is committed as `running`: anything else fails it too, never leaves it.
            log.exception("a fix failed", extra={"action": action})
            detail, result = UNEXPECTED, "failed"
        await self.engine.store.finish(scope, row.id, result, detail)
        said = f"{ACTION_WORDS[action]}: {detail}"
        await self.alerts.note(scope, subject, "fix_asked", said, by=user)
        done = replace(row, result=result, detail=detail)
        if result == "failed":
            raise KitError(
                f"{ACTION_WORDS[action]} failed: {detail}", status=502, code="fix_failed"
            )
        return done

    async def _act(self, scope: Scope, subject: str, action: str, user: str) -> str:
        if action == "restart":
            done = await self.clients.restart(subject.removeprefix("part:"))
            return str(done.get("state") or "restarted")
        assert scope is not None
        if action in ("reload", "identify"):
            device = subject.removeprefix("screen:")
            await self.clients.screen_command(scope, device, action, user)
            return "sent to the screen"
        await self.clients.reconnect(scope)
        return "asked the bot"

    async def set_switch(self, user: str, rule: str, part: str | None, on: bool) -> None:
        if rule not in RULES or (part is not None) != (rule == "restart_down_part"):
            raise KitError("no such rule", status=404, code="not_found")
        key = rule if part is None else f"{rule}:{self._part(part)}"
        # The key's own value, as its switch shows it: a part's is apart from the rule's.
        was = (await self.engine.store.switches()).get(key, RULES[rule].default_on)
        if was == on:
            return  # nothing changes, so nothing to audit
        changes = {"on": {"old": was, "new": on}}
        await self.alerts.audited_change(None, user, "admin.fix_rule.changed", key, changes)
        await self.engine.store.set_switch(key, on, user, self.alerts.clock())
