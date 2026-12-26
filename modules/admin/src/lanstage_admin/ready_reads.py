"""What "Before the doors open" reads (contracts/admin.md, Before the doors open; #1599, #1602):
each part's `GET /internal/<module>/readiness`, asked at once as admin's service, and admin's own
check that somebody besides the owner has a crew role.

A part switched off for the event is not asked; one that does not answer, refuses or answers
nonsense is left out. The page names both in one quiet line, and never waits for either longer
than the other parts' reads (parts_api.py, WAIT_S).
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable, Collection, Sequence
from dataclasses import dataclass
from typing import Any

from lanstage_kit.readiness import Fix, ReadinessCheck, parse_readiness

from .parts_api import PartsApi

# Each part with checks, as the quiet line names it. Screen, the bot, Food, the tournament, Games
# and Moments can be switched off (their `<module>.enabled` flag); the run of show, the theme and
# the event's record cannot.
READY_PARTS = {
    "screen": "the screens",
    "agenda": "the run of show",
    "theming": "the theme",
    "bot": "the bot",
    "tenants": "the venue and the doors' time",
    "pizza": "Food",
    "tournament": "the tournament",
    "games": "Games",
    "moments": "Moments",
}
Users = Callable[[], Awaitable[Sequence[tuple[Any, str | None]]]]


@dataclass(frozen=True)
class Readiness:
    checks: tuple[ReadinessCheck, ...]
    off: tuple[str, ...] = ()
    """Parts switched off for the event, never asked."""
    unanswered: tuple[str, ...] = ()
    """Parts asked that gave no readable answer."""

    def left(self) -> list[ReadinessCheck]:
        """What is not ready, worst first; the parts' own order within each severity."""
        waiting = [c for c in self.checks if not c.ready]
        return sorted(waiting, key=lambda c: c.severity != "serious")


def crew_check(users: Sequence[tuple[Any, str | None]]) -> ReadinessCheck:
    """Somebody besides the owner holds a role: one person cannot run the door alone."""
    return ReadinessCheck(
        id="admin.crew",
        name="crew",
        severity="minor",
        ready=any(role is not None and role != "owner" for _, role in users),
        text="Nobody but the owner has a role",
        why="One person cannot run the door, the screens and the food alone.",
        read_right="admin.settings.read",
        fix=Fix("/admin/people", "Give someone a role", "admin.rights.write"),
    )


async def read_readiness(
    parts: PartsApi | None, tenant: str, off: Collection[str], users: Users
) -> Readiness:
    asked = [p for p in READY_PARTS if p not in off]
    if parts is None:
        answers: list[Any] = [None] * len(asked)
    else:
        answers = list(await asyncio.gather(*(parts.readiness(p, tenant) for p in asked)))
    checks: list[ReadinessCheck] = []
    unanswered: list[str] = []
    for part, answer in zip(asked, answers, strict=True):
        found = parse_readiness(answer)
        if found is None:
            unanswered.append(part)
        else:
            checks.extend(found)
    checks.append(crew_check(await users()))
    return Readiness(
        tuple(checks),
        off=tuple(p for p in READY_PARTS if p in off),
        unanswered=tuple(unanswered),
    )
