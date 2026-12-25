"""The alert engine's rules (alert_rules.py): canccumanager's `state.test.ts` and `alerts.test.ts`
as the spec, ported to incidents (step 10 plan, Port as is), with the timings of D2 A and the
edges of E4-E6, E12, E14 and O8."""

from __future__ import annotations

import itertools
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any

from lanstage_admin.alert_rules import (
    Context,
    Fact,
    Incident,
    Mute,
    Timing,
    ack,
    next_state,
    step,
)

T0 = datetime(2026, 12, 20, 20, 0, tzinfo=UTC)


def run(observed: list[str], needed: int = 2) -> tuple[str | None, list[str]]:
    current: str | None = None
    pending: str | None = None
    count = 0
    changes = []
    for seen in observed:
        r = next_state(current, pending, count, seen, needed)
        current, pending, count = r.current, r.pending, r.count
        if r.change:
            changes.append(f"{r.change[0]}->{r.change[1]}")
    return current, changes


class TestDebounce:
    """state.test.ts, with the legacy's two polls; D2 A confirms after three."""

    def test_first_observation_sets_without_a_change(self) -> None:
        assert run(["down"]) == ("down", [])

    def test_a_single_blip_changes_nothing(self) -> None:
        assert run(["ok", "down", "ok", "ok"]) == ("ok", [])

    def test_changes_after_two_agreeing_polls(self) -> None:
        assert run(["ok", "down", "down"]) == ("down", ["ok->down"])

    def test_an_a_b_a_flicker_never_changes(self) -> None:
        assert run(["ok", "down", "degraded", "down", "degraded"]) == ("ok", [])

    def test_records_recovery(self) -> None:
        assert run(["ok", "down", "down", "ok", "ok"])[1] == ["ok->down", "down->ok"]

    def test_three_checks_in_a_row_with_d2(self) -> None:
        assert run(["ok", "down", "down"], needed=3) == ("ok", [])
        assert run(["ok", "down", "down", "down"], needed=3) == ("down", ["ok->down"])
        assert run(["ok", "down", "down", "ok", "down", "down"], needed=3) == ("ok", [])


class Desk:
    """One audience's facts and open incidents, stepped by a clock, as the engine does."""

    def __init__(self, *, in_window: bool = True, timing: Timing | None = None) -> None:
        self.now = T0
        self.facts: dict[str, Fact] = {}
        self.open: dict[str, Incident] = {}
        self.closed: list[Incident] = []
        self.events: list[tuple[str, dict[str, Any]]] = []
        self.in_window = in_window
        self.mutes: dict[str, Mute] = {}
        self.grace: dict[str, datetime] = {}
        self.timing = timing or Timing()
        self._ids = (f"inc{n}" for n in itertools.count(1))

    def see(self, subject: str, kind: str | None, **extra: Any) -> None:
        """The subject is `kind` (not ok) or ok (None) from now."""
        was = self.facts.get(subject)
        flips = was.flips if was else ()
        if was is not None and was.ok != (kind is None):
            flips = (*flips, self.now)
        self.facts[subject] = Fact(
            subject, kind is None, self.now, kind, extra.pop("name", subject), flips=flips, **extra
        )

    def tick(self, minutes: float = 0) -> list[str]:
        self.now += timedelta(minutes=minutes)
        ctx = Context(self.now, "event", self.in_window, self.mutes, self.grace)
        said = []
        for out in step(self.facts, self.open, ctx, self.timing, lambda: next(self._ids)):
            inc = out.incident
            if inc.closed_at is None:
                self.open[inc.subject] = inc
            else:
                self.open.pop(inc.subject, None)
                self.closed.append(inc)
            if out.event:
                self.events.append((out.event, out.data))
                said.append(out.event + ("" if out.data["deliver"] else " (kept)"))
        return said

    def delivered(self) -> list[str]:
        return [e for e, d in self.events if d["deliver"]]


class TestIncidents:
    def test_the_start_and_the_recovery_once_each_then_nothing(self) -> None:
        desk = Desk()
        desk.see("screen:a", "screen_dark")
        assert desk.tick() == []
        assert desk.tick(1.9) == []
        assert desk.tick(0.2) == ["admin.alert.opened"]
        assert desk.tick(1) == []
        desk.see("screen:a", None)
        assert desk.tick(0.2) == []  # back, not yet sure
        assert desk.tick(0.4) == ["admin.alert.recovered"]
        assert desk.tick(60) == []
        assert desk.closed[0].closed_at is not None

    def test_the_recovery_s_title_says_it_is_back(self) -> None:
        desk = Desk()
        desk.see("screen:a", "screen_dark")
        desk.tick(2.1)
        desk.see("screen:a", None)
        desk.tick(0.6)
        (_, opened), (_, back) = desk.events
        assert opened["title"].endswith(" is dark")
        assert back["title"] == opened["title"].removesuffix(" is dark") + " is back"

    def test_a_blip_back_inside_the_hold_keeps_the_same_incident(self) -> None:
        desk = Desk()
        desk.see("bot", "bot_offline")
        desk.tick(1.1)
        desk.see("bot", None)
        desk.tick(0.2)
        desk.see("bot", "bot_offline")
        assert desk.tick(0.2) == []
        assert list(desk.open) == ["bot"] and desk.closed == []

    def test_part_down_is_confirmed_at_once_and_slow_waits_five_minutes(self) -> None:
        desk = Desk()
        desk.see("part:agenda", "part_slow")
        assert desk.tick(4.9) == []
        assert desk.tick(0.2) == ["admin.alert.opened"]
        desk.see("part:pizza", "part_down")
        assert desk.tick() == ["admin.alert.opened"]

    def test_slow_to_down_is_one_change_of_the_same_incident(self) -> None:
        desk = Desk()
        desk.see("part:agenda", "part_slow")
        desk.tick(5)
        desk.see("part:agenda", "part_down")
        assert desk.tick() == ["admin.alert.changed"]
        inc = desk.open["part:agenda"]
        assert (inc.kind, inc.state) == ("part_down", "down")
        assert desk.events[-1][1]["state"] == "down"

    def test_a_kind_switched_off_opens_nothing(self) -> None:
        desk = Desk(timing=Timing(kinds_off=frozenset({"screen_dark"})))
        desk.see("screen:a", "screen_dark")
        assert desk.tick(10) == []

    def test_a_subject_whose_fact_is_gone_recovers(self) -> None:
        desk = Desk()
        desk.see("screen:a", "screen_dark")
        desk.tick(3)
        del desk.facts["screen:a"]
        assert desk.tick() == ["admin.alert.recovered"]


class TestReminders:
    def test_every_30_minutes_while_open_counted_from_the_last_message(self) -> None:
        desk = Desk()
        desk.see("screen:a", "screen_dark")
        desk.tick(2)
        assert desk.tick(29) == []
        assert desk.tick(1) == ["admin.alert.reminded"]
        assert desk.tick(29) == []
        assert desk.tick(1) == ["admin.alert.reminded"]
        assert desk.events[-1][1]["number"] == 2
        assert desk.events[-1][1]["since"] == (T0 + timedelta(minutes=2)).isoformat()

    def test_none_after_ack_and_the_first_ack_stands(self) -> None:
        desk = Desk()
        desk.see("screen:a", "screen_dark")
        desk.tick(2)
        inc, data = ack(desk.open["screen:a"], "u_1", "on it", desk.now, desk.in_window)
        assert data is not None and data["actor_user_id"] == "u_1"
        desk.open["screen:a"] = inc
        again, second = ack(inc, "u_2", None, desk.now, desk.in_window)
        assert second is None and again.acked_by == "u_1"
        assert desk.tick(90) == []

    def test_acking_a_recovered_incident_changes_nothing(self) -> None:
        desk = Desk()
        desk.see("screen:a", "screen_dark")
        desk.tick(2)
        desk.see("screen:a", None)
        desk.tick(1)
        inc, data = ack(desk.closed[0], "u_1", None, desk.now, True)
        assert data is None and inc.acked_at is None

    def test_none_after_recovery(self) -> None:
        desk = Desk()
        desk.see("screen:a", "screen_dark")
        desk.tick(2)
        desk.see("screen:a", None)
        desk.tick(1)
        assert desk.tick(120) == []


class TestMutes:
    def test_a_muted_subject_is_kept_not_sent(self) -> None:
        desk = Desk()
        desk.mutes["screen:a"] = Mute(T0 + timedelta(hours=1), "u_1", "cable")
        desk.see("screen:a", "screen_dark")
        assert desk.tick(2) == ["admin.alert.opened (kept)"]
        assert desk.tick(45) == []
        assert desk.open["screen:a"].told_at is None

    def test_a_mute_that_ends_while_not_ok_reminds_at_once(self) -> None:
        desk = Desk()
        desk.see("screen:a", "screen_dark")
        desk.tick(2)
        until = desk.now + timedelta(minutes=15)
        desk.open["screen:a"] = replace(desk.open["screen:a"], muted_until=until)
        desk.mutes["screen:a"] = Mute(until, "u_1", None)
        assert desk.tick(14) == []
        del desk.mutes["screen:a"]
        assert desk.tick(1) == ["admin.alert.reminded"]
        assert desk.events[-1][1]["mute_ended"] is True


class TestStorms:
    def test_keeps_changing_after_four_changes_in_ten_minutes(self) -> None:
        """E4: one "keeps changing" change, then quiet until it holds five minutes."""
        desk = Desk()
        desk.see("screen:a", "screen_dark")
        desk.tick(2)
        for _ in range(2):
            desk.see("screen:a", None)
            desk.tick(0.2)
            desk.see("screen:a", "screen_dark")
            desk.tick(0.2)
        assert desk.events[-1][0] == "admin.alert.changed"
        assert desk.events[-1][1]["state"] == "keeps_changing"
        desk.see("screen:a", None)
        assert desk.tick(1) == []  # back, but it must hold five minutes
        assert desk.tick(4) == ["admin.alert.recovered"]

    def test_keeps_changing_that_holds_down_is_down_again(self) -> None:
        desk = Desk()
        desk.see("screen:a", "screen_dark")
        desk.tick(2)
        for _ in range(2):
            desk.see("screen:a", None)
            desk.tick(0.2)
            desk.see("screen:a", "screen_dark")
            desk.tick(0.2)
        assert desk.tick(5) == ["admin.alert.changed"]
        assert desk.events[-1][1]["state"] == "down"

    def test_holding_after_keeps_changing_is_said_once(self) -> None:
        """E4: four flips in a minute, then dark for good: once "keeps changing", once "down",
        then nothing more while the old flips are still inside the ten minutes."""
        desk = Desk()
        desk.see("screen:a", "screen_dark")
        desk.tick(2)
        for _ in range(2):
            desk.see("screen:a", None)
            desk.tick(0.2)
            desk.see("screen:a", "screen_dark")
            desk.tick(0.2)
        for _ in range(6 * 15):
            desk.tick(1 / 6)
        states = [d["state"] for e, d in desk.events if e == "admin.alert.changed"]
        assert states == ["keeps_changing", "down"]

    def test_keeps_changing_again_after_a_hold_counts_new_flips(self) -> None:
        desk = Desk()
        desk.see("screen:a", "screen_dark")
        desk.tick(2)
        for _ in range(2):
            desk.see("screen:a", None)
            desk.tick(0.2)
            desk.see("screen:a", "screen_dark")
            desk.tick(0.2)
        desk.tick(5)  # holds down
        desk.tick(1)
        for _ in range(2):
            desk.see("screen:a", None)
            desk.tick(0.2)
            desk.see("screen:a", "screen_dark")
            desk.tick(0.2)
        states = [d["state"] for e, d in desk.events if e == "admin.alert.changed"]
        assert states == ["keeps_changing", "down", "keeps_changing"]

    def test_recovered_while_muted_is_kept(self) -> None:
        """contracts/admin.md: a muted subject holds delivery, also of the back message."""
        desk = Desk()
        desk.see("screen:a", "screen_dark")
        desk.tick(2)
        until = desk.now + timedelta(hours=1)
        desk.open["screen:a"] = replace(desk.open["screen:a"], muted_until=until)
        desk.mutes["screen:a"] = Mute(until, "u_1", None)
        desk.tick(10)
        desk.see("screen:a", None)
        assert desk.tick(1) == ["admin.alert.recovered (kept)"]

    def test_a_told_recovery_inside_deploy_grace_is_delivered_a_join_is_kept(self) -> None:
        """#1591: a part told down that comes back with a new version says it is back; grace
        holds only what it would say while the new version settles."""
        desk = Desk()
        desk.see("part:screen", "part_down")
        desk.see("part:agenda", "part_down")
        assert desk.tick() == ["admin.alert.opened", "admin.alert.opened"]
        desk.grace["part:screen"] = desk.now + timedelta(minutes=3)
        desk.grace["part:agenda"] = desk.now + timedelta(minutes=3)
        desk.see("part:screen", None)
        desk.facts["part:agenda"] = replace(desk.facts["part:agenda"], folded_into="cause:x")
        assert desk.tick(1) == ["admin.alert.recovered", "admin.alert.changed (kept)"]

    def test_a_told_recovery_inside_deploy_grace_still_keeps_to_the_window(self) -> None:
        desk = Desk()
        desk.see("part:screen", "part_down")
        assert desk.tick() == ["admin.alert.opened"]
        desk.grace["part:screen"] = desk.now + timedelta(minutes=3)
        desk.in_window = False
        desk.see("part:screen", None)
        assert desk.tick(1) == ["admin.alert.recovered (kept)"]

    def test_a_told_recovery_inside_deploy_grace_still_keeps_to_a_mute(self) -> None:
        desk = Desk()
        desk.see("part:screen", "part_down")
        assert desk.tick() == ["admin.alert.opened"]
        until = desk.now + timedelta(hours=1)
        desk.open["part:screen"] = replace(desk.open["part:screen"], muted_until=until)
        desk.mutes["part:screen"] = Mute(until, "u_1", None)
        desk.grace["part:screen"] = desk.now + timedelta(minutes=3)
        desk.see("part:screen", None)
        assert desk.tick(1) == ["admin.alert.recovered (kept)"]

    def test_deploy_grace_holds_the_message_until_it_ends(self) -> None:
        """E5: a part answering with a new version waits three minutes before alerting."""
        desk = Desk()
        desk.grace["part:screen"] = T0 + timedelta(minutes=3)
        desk.see("part:screen", "part_down")
        assert desk.tick() == ["admin.alert.opened (kept)"]
        desk.see("part:screen", None)
        assert desk.tick(1) == ["admin.alert.recovered (kept)"]
        assert desk.delivered() == []

    def test_still_down_after_the_grace_is_told_once(self) -> None:
        desk = Desk()
        desk.grace["part:screen"] = T0 + timedelta(minutes=3)
        desk.see("part:screen", "part_down")
        desk.tick()
        assert desk.tick(3) == ["admin.alert.reminded"]
        assert desk.events[-1][1]["first"] is True
        assert desk.tick(1) == []

    def test_a_folded_subject_joins_its_cause(self) -> None:
        """E6 and O8: a part (or screen) that joins one incident for its cause closes as joined."""
        desk = Desk()
        desk.see("part:agenda", "part_down")
        desk.tick()
        desk.facts["part:agenda"] = replace(desk.facts["part:agenda"], folded_into="cause:postgres")
        desk.see("cause:postgres", "part_down", parts=("agenda", "pizza"))
        said = desk.tick()
        assert said == ["admin.alert.changed", "admin.alert.opened"]
        assert desk.events[0 - 2][1]["state"] == "joined"
        assert desk.open["cause:postgres"].parts == ("agenda", "pizza")


class TestTheWindowInTheEngine:
    def test_outside_the_window_the_incident_is_kept_and_marked(self) -> None:
        desk = Desk(in_window=False)
        desk.see("screen:a", "screen_dark")
        assert desk.tick(2) == ["admin.alert.opened (kept)"]
        assert desk.open["screen:a"].told_at is None
        assert desk.tick(60) == []  # no reminders either

    def test_opened_and_closed_outside_sends_nothing(self) -> None:
        desk = Desk(in_window=False)
        desk.see("screen:a", "screen_dark")
        desk.tick(2)
        desk.see("screen:a", None)
        desk.tick(1)
        desk.in_window = True
        desk.tick(1)
        assert desk.delivered() == []

    def test_the_window_opening_on_an_open_incident_sends_one_message(self) -> None:
        desk = Desk(in_window=False)
        desk.see("screen:a", "screen_dark")
        desk.tick(2)
        desk.tick(70)  # two reminders missed
        desk.in_window = True
        assert desk.tick() == ["admin.alert.reminded"]
        assert desk.events[-1][1] | {} == desk.events[-1][1]
        assert desk.events[-1][1]["first"] is True
        assert desk.tick(1) == []
        assert desk.tick(29) == ["admin.alert.reminded"]

    def test_quiet_hours_starting_and_ending_mid_incident(self) -> None:
        desk = Desk()
        desk.see("screen:a", "screen_dark")
        desk.tick(2)
        desk.in_window = False  # quiet hours start
        assert desk.tick(60) == []
        desk.see("screen:a", None)
        assert desk.tick(1) == ["admin.alert.recovered (kept)"]
        desk.see("screen:a", "screen_dark")
        desk.tick(2)
        desk.in_window = True  # quiet hours end
        assert desk.tick() == ["admin.alert.reminded"]
