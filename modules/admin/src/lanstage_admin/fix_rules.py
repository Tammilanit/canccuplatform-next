"""The auto-fix rules (#1304, D11, E7), pure: canccumanager's auto-restart engine
(`autorestart.ts`, its `autorestart.test.ts` the spec), now on typed actions with its facts given.

A rule watches one subject at a time: once its trigger has held for the rule's time it tries its
action, waits its cooldown between tries, and after three tries in 30 minutes gives up, said
once, until the subject recovers; a recovery starts the count of time over, while tries inside the
last 30 minutes still count (so a subject that keeps breaking gives up again at once). It never
acts on a muted subject. A guarded rule (a part's restart) waits while any live event has
something running a restart could drop (E8 A): it says so once, as a "blocked" entry, not a state
change of the subject (legacy P4), and tries when the hall is clear. The engine (fix_engine.py)
feeds it the facts and keeps the track and the tries in Postgres, so a new engine continues.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from typing import Literal

WINDOW = timedelta(minutes=30)


@dataclass(frozen=True)
class Rule:
    key: str
    title: str
    scope: Literal["event", "platform"]
    action: Literal["reload", "reconnect", "restart"]
    after_s: int  # how long the trigger holds before the first try
    cooldown_s: int
    max_tries: int
    guarded: bool
    default_on: bool
    when: str  # the trigger, in words (the Fixes page)
    then: str  # the limits, in words


RULES: dict[str, Rule] = {
    r.key: r
    for r in (
        Rule(
            "reload_stuck_screen",
            "Reload a stuck screen",
            "event",
            "reload",
            60,
            300,
            3,
            False,
            True,
            "When a screen is online but has drawn nothing for 60 s.",
            'Wait 5 min between tries · at most 3 in 30 min · then one "gave up" alert',
        ),
        Rule(
            "reconnect_bot",
            "Reconnect an event's bot",
            "event",
            "reconnect",
            60,
            120,
            3,
            False,
            True,
            "When an event's own bot is offline for 1 min and Discord still accepts its token.",
            "Wait 2 min between tries · at most 3 in 30 min · never with a refused token",
        ),
        Rule(
            "restart_down_part",
            "Restart a part that is down",
            "platform",
            "restart",
            120,
            300,
            3,
            True,
            False,
            "When a part is down for 2 min while Postgres and Valkey are ok.",
            "Waits while any live event has a takeover, an emergency or a tournament session "
            "on the screens",
        ),
    )
}


@dataclass(frozen=True)
class Track:
    """What the engine keeps of one subject under one rule between rounds."""

    since: datetime | None = None  # the trigger has held since
    gave_up_at: datetime | None = None
    blocked_at: datetime | None = None  # said "blocked" since the guard last cleared
    waiting: bool = False  # blocked now: the guard holds it
    idle: bool = False  # the action is not this subject's (a shared bot): nothing until it is back
    name: str = ""  # the subject's name, for the alert a gave-up or a block opens


@dataclass(frozen=True)
class Step:
    track: Track
    do: Literal["none", "run", "gave_up", "blocked"]


def step(
    rule: Rule,
    track: Track,
    *,
    now: datetime,
    triggered: bool,
    muted: bool,
    runs: list[datetime],
    guard_clear: bool,
) -> Step:
    """One round for one subject. `runs` are the rule's automatic tries on it, any age."""
    if not triggered:
        return Step(Track(), "none")  # recovered: counting and a spent cap start over
    since = track.since or now
    track = replace(track, since=since)
    due = now - since >= timedelta(seconds=rule.after_s)
    if not due or track.gave_up_at is not None or track.idle or muted:
        return Step(track, "none")
    if rule.guarded and not guard_clear:
        if track.blocked_at is not None:
            return Step(replace(track, waiting=True), "none")
        return Step(replace(track, blocked_at=now, waiting=True), "blocked")
    # Clear: a later block is a new one, said and dated anew (its incident's since).
    track = replace(track, waiting=False, blocked_at=None)
    recent = [r for r in runs if now - r < WINDOW]
    if len(recent) >= rule.max_tries:
        return Step(replace(track, gave_up_at=now), "gave_up")
    if recent and now - max(recent) < timedelta(seconds=rule.cooldown_s):
        return Step(track, "none")
    return Step(track, "run")
