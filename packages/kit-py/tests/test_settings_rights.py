"""Who may see and change a module's settings (#746, contracts/admin.md, Settings: who)."""

from __future__ import annotations

from lanstage_kit.settings_rights import (
    may_read_settings,
    may_write_settings,
    settings_write_right,
)


def test_a_module_lead_changes_that_modules_settings_and_no_others() -> None:
    lead = {"pizza.settings.write", "pizza.order.manage"}
    assert settings_write_right("pizza") == "pizza.settings.write"
    assert may_write_settings(lead, "pizza")
    assert not may_write_settings(lead, "screen")
    assert not may_read_settings(lead, "screen")


def test_organisers_change_every_modules_settings() -> None:
    organiser = {"admin.settings.read", "admin.settings.write"}
    for module in ("pizza", "screen", "admin", "notify"):
        assert may_write_settings(organiser, module)
        assert may_read_settings(organiser, module)


def test_a_modules_other_crew_read_its_settings_and_change_none() -> None:
    crew = {"pizza.order.manage"}
    assert may_read_settings(crew, "pizza")
    assert not may_write_settings(crew, "pizza")


def test_reading_every_settings_is_not_changing_them() -> None:
    reader = {"admin.settings.read"}
    assert may_read_settings(reader, "screen")
    assert not may_write_settings(reader, "screen")


def test_nobody_else_sees_a_modules_settings() -> None:
    assert not may_read_settings(set(), "pizza")
    # A right of another module, or one whose name only starts like the module's, is no crew.
    assert not may_read_settings({"pizzas.order.manage", "screen.devices.read"}, "pizza")


def test_admins_own_settings_stay_the_organisers() -> None:
    # Whoever is on duty holds admin rights, but the event's basics are the organisers' alone,
    # and no `admin.settings.write` of a module lead exists to change them.
    on_duty = {"admin.health.read", "admin.alerts.ack", "admin.alerts.mute"}
    assert not may_read_settings(on_duty, "admin")
    assert not may_write_settings(on_duty, "admin")
