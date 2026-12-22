"""Where fixes are kept (migrations/012_fixes.sql): the fix log, which is also what the rules
count their tries in, each rule's track of each subject, and the superadmin's rule switches. An
event's rows are the event's (`scope` its tenant id); the platform's are `scope` None, as the
alert store (alert_store.py). MemoryFixStore is the tests' and a stack without Postgres'."""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime
from typing import Any, Protocol

from .alert_store import Scope
from .fix_rules import RULES, Track


@dataclass(frozen=True)
class FixRow:
    """One fix: `rule` set for an automatic one, `actor_user_id` for a person's."""

    id: str
    at: datetime
    subject: str
    name: str  # the subject's name, as people read it
    action: str  # restart, reload, identify, reconnect
    result: str  # running, done, failed, gave_up, blocked
    rule: str | None = None
    actor_user_id: str | None = None
    detail: str = ""  # the result in words: "back in 14 s", "token refused", what ran live

    @property
    def automatic(self) -> bool:
        return self.rule is not None


def track_json(t: Track) -> dict[str, Any]:
    def iso(v: datetime | None) -> str | None:
        return v.isoformat() if v else None

    return {
        "since": iso(t.since),
        "gave_up_at": iso(t.gave_up_at),
        "blocked_at": iso(t.blocked_at),
        "waiting": t.waiting,
        "idle": t.idle,
        "name": t.name,
    }


def track_of(body: dict[str, Any]) -> Track:
    def at(v: Any) -> datetime | None:
        return datetime.fromisoformat(v) if isinstance(v, str) else None

    return Track(
        at(body.get("since")),
        at(body.get("gave_up_at")),
        at(body.get("blocked_at")),
        bool(body.get("waiting")),
        bool(body.get("idle")),
        str(body.get("name") or ""),
    )


def switch_on(switches: dict[str, bool], rule: str, part: str | None = None) -> bool:
    """A rule's switch (its default until set); "Restart a part that is down" also per part."""
    on = switches.get(rule, RULES[rule].default_on if part is None else True)
    if part is None:
        return on
    return on and switches.get(f"{rule}:{part}", RULES[rule].default_on)


class FixStore(Protocol):
    async def add(self, scope: Scope, row: FixRow) -> None: ...

    async def finish(self, scope: Scope, fix_id: str, result: str, detail: str) -> None: ...

    async def log(self, scope: Scope, since: datetime) -> list[FixRow]:
        """Newest first."""
        ...

    async def runs(self, scope: Scope, rule: str, subject: str, since: datetime) -> list[datetime]:
        """The rule's automatic tries on the subject since then (gave-up and blocked rows are
        no tries)."""
        ...

    async def tracks(self, scope: Scope) -> dict[tuple[str, str], Track]: ...

    async def save_track(self, scope: Scope, rule: str, subject: str, track: Track) -> None:
        """An empty track (recovered) is dropped."""
        ...

    async def switches(self) -> dict[str, bool]: ...

    async def set_switch(self, key: str, on: bool, actor: str, now: datetime) -> None: ...

    async def forget_tenant(self, tenant: str) -> None: ...

    async def close_stale(self, scope: Scope, before: datetime) -> int:
        """Fail the tries still `running` that started before then: an admin that died between
        a try's row and its finish left them. They still count as tries. Returns how many."""
        ...

    async def sweep_platform(self, before: datetime) -> int:
        """The platform's fix rows older than its retention; an event's go with the event."""
        ...


TRIES = ("running", "done", "failed")
STALE_DETAIL = "admin stopped before it finished"


class MemoryFixStore:
    def __init__(self) -> None:
        self.rows: dict[Scope, list[FixRow]] = {}
        self.track_rows: dict[Scope, dict[tuple[str, str], Track]] = {}
        self.switch_rows: dict[str, bool] = {}

    async def add(self, scope: Scope, row: FixRow) -> None:
        self.rows.setdefault(scope, []).append(row)

    async def finish(self, scope: Scope, fix_id: str, result: str, detail: str) -> None:
        rows = self.rows.get(scope, [])
        for n, row in enumerate(rows):
            if row.id == fix_id:
                rows[n] = replace(row, result=result, detail=detail)

    async def log(self, scope: Scope, since: datetime) -> list[FixRow]:
        found = [r for r in self.rows.get(scope, []) if r.at >= since]
        return sorted(found, key=lambda r: r.at, reverse=True)

    async def runs(self, scope: Scope, rule: str, subject: str, since: datetime) -> list[datetime]:
        return [
            r.at
            for r in self.rows.get(scope, [])
            if r.rule == rule and r.subject == subject and r.at >= since and r.result in TRIES
        ]

    async def tracks(self, scope: Scope) -> dict[tuple[str, str], Track]:
        return dict(self.track_rows.get(scope, {}))

    async def save_track(self, scope: Scope, rule: str, subject: str, track: Track) -> None:
        held = self.track_rows.setdefault(scope, {})
        if track == Track():
            held.pop((rule, subject), None)
        else:
            held[(rule, subject)] = track

    async def switches(self) -> dict[str, bool]:
        return dict(self.switch_rows)

    async def set_switch(self, key: str, on: bool, actor: str, now: datetime) -> None:
        self.switch_rows[key] = on

    async def forget_tenant(self, tenant: str) -> None:
        self.rows.pop(tenant, None)
        self.track_rows.pop(tenant, None)

    async def close_stale(self, scope: Scope, before: datetime) -> int:
        rows = self.rows.get(scope, [])
        stale = [n for n, r in enumerate(rows) if r.result == "running" and r.at < before]
        for n in stale:
            rows[n] = replace(rows[n], result="failed", detail=STALE_DETAIL)
        return len(stale)

    async def sweep_platform(self, before: datetime) -> int:
        kept = [r for r in self.rows.get(None, []) if r.at >= before]
        gone = len(self.rows.get(None, [])) - len(kept)
        self.rows[None] = kept
        return gone
