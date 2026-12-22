"""The auto-fix rules (#1304, D11, E7): canccumanager's `autorestart.test.ts` as the spec, ported to
the pure step of fix_rules.py. A trigger held for the rule's time, a cooldown between tries, at
most three tries in 30 minutes, then one "gave up" until the subject recovers; never for a muted
subject; a guarded rule waits while something live runs, and says so once."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

from lanstage_admin.fix_rules import RULES, Rule, Track, step

T0 = datetime(2026, 10, 23, 18, 0, tzinfo=UTC)
SCREEN = RULES["reload_stuck_screen"]
PART = RULES["restart_down_part"]


@dataclass
class World:
    """One subject under one rule: the engine's saved track and its runs, as the store keeps
    them (so a new engine continues where the last one stopped)."""

    rule: Rule = SCREEN
    now: datetime = T0
    track: Track = field(default_factory=Track)
    runs: list[datetime] = field(default_factory=list)
    said: list[str] = field(default_factory=list)

    def tick(
        self, advance_s: float, *, triggered: bool = True, muted: bool = False, guard: bool = True
    ) -> str:
        self.now += timedelta(seconds=advance_s)
        out = step(
            self.rule,
            self.track,
            now=self.now,
            triggered=triggered,
            muted=muted,
            runs=self.runs,
            guard_clear=guard,
        )
        self.track = out.track
        if out.do == "run":
            self.runs.append(self.now)
        elif out.do != "none":
            self.said.append(out.do)
        return out.do


def test_the_rules_and_their_numbers() -> None:
    assert (SCREEN.after_s, SCREEN.cooldown_s, SCREEN.max_tries, SCREEN.guarded) == (
        60,
        300,
        3,
        False,
    )
    bot = RULES["reconnect_bot"]
    assert (bot.after_s, bot.cooldown_s, bot.max_tries, bot.guarded) == (60, 120, 3, False)
    assert (PART.after_s, PART.max_tries, PART.guarded, PART.default_on) == (120, 3, True, False)
    assert SCREEN.default_on and bot.default_on


def test_does_not_run_before_its_time_then_runs_once() -> None:
    w = World()
    assert w.tick(0) == "none"
    assert w.tick(30) == "none"
    assert w.tick(31) == "run"
    assert len(w.runs) == 1


def test_nothing_while_the_trigger_is_off_and_a_recovery_resets_the_timer() -> None:
    w = World()
    w.tick(0)
    w.tick(30)
    w.tick(20, triggered=False)
    w.tick(0)
    assert w.tick(40) == "none"
    assert w.runs == []


def test_respects_the_cooldown() -> None:
    w = World()
    w.tick(0)
    w.tick(61)
    assert w.tick(120) == "none"
    assert w.tick(181) == "run"
    assert len(w.runs) == 2


def test_gives_up_after_the_cap_once_then_resumes_after_a_recovery() -> None:
    w = World()
    w.tick(0)
    for _ in range(3):
        assert w.tick(301) == "run"
    assert w.tick(301) == "gave_up"
    assert w.tick(301) == "none"
    assert len(w.runs) == 3 and w.said == ["gave_up"]
    assert w.track.gave_up_at is not None
    w.tick(30, triggered=False)
    assert w.track.gave_up_at is None
    # Old tries still inside the 30 minutes: the cap trips again, once.
    w.tick(0)
    w.tick(61)
    assert w.said == ["gave_up", "gave_up"] and len(w.runs) == 3
    # A recovery after the window has passed: it runs again.
    w.tick(31 * 60, triggered=False)
    w.tick(0)
    assert w.tick(61) == "run"
    assert len(w.runs) == 4


def test_never_for_a_muted_subject() -> None:
    w = World()
    w.tick(0, muted=True)
    assert w.tick(120, muted=True) == "none"
    assert w.runs == []


def test_a_guarded_rule_waits_while_something_runs_and_says_so_once() -> None:
    w = World(rule=PART)
    w.tick(0, guard=False)
    assert w.tick(121, guard=False) == "blocked"
    assert w.tick(30, guard=False) == "none"
    assert w.tick(30, guard=False) == "none"
    assert w.runs == [] and w.said == ["blocked"]
    assert w.track.waiting
    # The hall is clear: it runs, and is no longer waiting.
    assert w.tick(30) == "run"
    assert not w.track.waiting


def test_an_unguarded_rule_ignores_the_guard() -> None:
    w = World()
    w.tick(0, guard=False)
    assert w.tick(61, guard=False) == "run"


def test_a_second_block_in_the_same_trouble_is_said_and_dated_anew() -> None:
    """After the guard cleared once, a new block is a new "blocked" entry, dated now: the incident
    it opens never carries the first block's time."""
    w = World(rule=PART)
    w.tick(0, guard=False)
    assert w.tick(121, guard=False) == "blocked"
    assert w.tick(30) == "run"
    assert w.track.blocked_at is None
    assert w.tick(400, guard=False) == "blocked"
    assert w.said == ["blocked", "blocked"]
    assert w.track.waiting and w.track.blocked_at == w.now
