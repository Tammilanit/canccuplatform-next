"""Deploy grace in the alert engine's rules (E5, alert_rules.py): a part answering with a new
version holds its incidents' messages for three minutes, but never the "is back" of one that was
told (#1591), which still keeps to the alert window and a mute."""

from __future__ import annotations

from dataclasses import replace
from datetime import timedelta

from test_alert_rules import T0, Desk

from lanstage_admin.alert_rules import Mute


class TestDeployGrace:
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
