"""An open incident follows what changes after it opened (#1410): its fact's latest detail, the
event's alert settings switching its kind off, and a mute that ends while it cannot be told."""

from __future__ import annotations

from dataclasses import replace
from datetime import timedelta

from test_alert_rules import Desk

from lanstage_admin.alert_rules import Mute


def test_a_kind_switched_off_stops_its_open_incident_s_reminders() -> None:
    desk = Desk()
    desk.see("screen:a", "screen_dark")
    desk.tick()
    assert desk.tick(2.1) == ["admin.alert.opened"]
    desk.timing = replace(desk.timing, kinds_off=frozenset({"screen_dark"}))
    assert desk.tick(31) == []
    assert desk.tick(31) == []
    # Back: the crew was told it is down, so they are told it is back.
    desk.see("screen:a", None)
    desk.tick(0.1)
    assert desk.tick(1) == ["admin.alert.recovered"]


def test_a_kind_switched_off_says_nothing_when_its_mute_ends() -> None:
    desk = Desk()
    desk.see("screen:a", "screen_dark")
    desk.tick()
    assert desk.tick(2.1) == ["admin.alert.opened"]
    until = desk.now + timedelta(minutes=15)
    desk.open["screen:a"] = replace(desk.open["screen:a"], muted_until=until)
    desk.mutes["screen:a"] = Mute(until, "u_1", None)
    desk.timing = replace(desk.timing, kinds_off=frozenset({"screen_dark"}))
    assert desk.tick(14) == []
    del desk.mutes["screen:a"]
    assert desk.tick(1) == []
    assert desk.open["screen:a"].muted_until is None


def _told_and_muted(desk: Desk) -> None:
    desk.see("screen:a", "screen_dark")
    desk.tick()
    assert desk.tick(2.1) == ["admin.alert.opened"]
    until = desk.now + timedelta(minutes=15)
    desk.open["screen:a"] = replace(desk.open["screen:a"], muted_until=until)
    desk.mutes["screen:a"] = Mute(until, "u_1", None)
    assert desk.tick(14) == []


def test_a_mute_ending_in_deploy_grace_reminds_once_the_grace_ends() -> None:
    desk = Desk()
    _told_and_muted(desk)
    desk.grace["screen:a"] = desk.now + timedelta(minutes=3)
    del desk.mutes["screen:a"]
    assert desk.tick(1) == []
    assert desk.tick(2.1) == ["admin.alert.reminded"]
    assert desk.events[-1][1]["mute_ended"] is True
    assert desk.open["screen:a"].muted_until is None


def test_a_mute_ending_outside_the_window_reminds_once_it_opens() -> None:
    desk = Desk()
    _told_and_muted(desk)
    desk.in_window = False
    del desk.mutes["screen:a"]
    assert desk.tick(1) == []
    desk.in_window = True
    assert desk.tick(1) == ["admin.alert.reminded"]
    assert desk.events[-1][1]["mute_ended"] is True


def test_an_open_incident_says_its_fact_s_latest_detail() -> None:
    desk = Desk()
    desk.see("storage", "storage_nearly_full", detail="91")
    desk.tick()
    desk.tick(10)
    assert desk.open["storage"].title() == "Storage is 91% full"
    desk.see("storage", "storage_nearly_full", detail="98")
    assert desk.tick(1) == []  # a new number is no message of its own
    assert desk.open["storage"].title() == "Storage is 98% full"
