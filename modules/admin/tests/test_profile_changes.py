"""What a profile load replaces, part by part, in words (#748; the admin control room brief,
sheet 09 C, U8)."""

from __future__ import annotations

from typing import Any

from lanstage_admin.declarations import Setting
from lanstage_admin.profile_changes import Setup, replaces

DECLARED = {
    "screen": [Setting("rotation_seconds", "integer", "Seconds per page")],
    "pizza": [
        Setting("ordering_open", "boolean", "Ordering open"),
        Setting("settle_to_payer", "boolean", "Settle to the payer"),
    ],
    "admin": [
        Setting("timezone", "string", "Time zone"),
        Setting("language", "string", "Language"),
        Setting("alerts_bot_offline", "boolean", "Alert when the bot is offline"),
    ],
}
LOOK = {"theme": {"colors": {"primary": "#3ddcff"}}, "logos": {"main": "assets/logo.svg"}}


def document(**more: Any) -> dict[str, Any]:
    return {"schema_version": 1, "name": "Last Event", "modules": ["screen"]} | more


def setup(**more: Any) -> Setup:
    return Setup(**({"profile": None, "settings": {}, "zone": "UTC", "logo": None} | more))


def rows(doc: dict[str, Any], now: Setup, **kw: Any) -> dict[str, str]:
    return dict(replaces(doc, now, DECLARED, **kw))


def test_a_setting_that_changes_is_named_under_its_part() -> None:
    doc = document(settings={"screen": {"rotation_seconds": 20}})
    now = setup(settings={"screen": {"rotation_seconds": 15}})
    assert rows(doc, now) == {"Screens settings": "Seconds per page"}


def test_a_setting_the_profile_leaves_out_goes_back_to_its_default_and_is_named() -> None:
    doc = document(settings={"pizza": {"ordering_open": True}})
    now = setup(settings={"pizza": {"ordering_open": True, "settle_to_payer": False}})
    assert rows(doc, now) == {"Food settings": "Settle to the payer"}


def test_settings_that_stay_the_same_are_not_listed() -> None:
    doc = document(settings={"screen": {"rotation_seconds": 15}})
    now = setup(settings={"screen": {"rotation_seconds": 15}})
    assert rows(doc, now) == {}


def test_many_changed_settings_are_counted_past_three() -> None:
    labels = [f"key_{n}" for n in range(5)]
    declared = {"screen": [Setting(k, "integer", f"Label {k[-1]}") for k in labels]}
    doc = document(settings={"screen": {k: 1 for k in labels}})
    got = dict(replaces(doc, setup(), declared))
    assert got == {"Screens settings": "Label 0, Label 1, Label 2 and 2 more"}


def test_the_time_zone_says_what_it_becomes() -> None:
    doc = document(settings={"admin": {"timezone": "Europe/Helsinki"}})
    assert rows(doc, setup(zone="UTC")) == {"Time zone": "UTC becomes Europe / Helsinki"}
    assert rows(doc, setup(zone="Europe/Helsinki")) == {}


def test_alert_settings_are_kept_for_someone_without_the_alert_right() -> None:
    doc = document(settings={"admin": {"alerts_bot_offline": False, "language": "fi"}})
    now = setup(settings={"admin": {"alerts_bot_offline": True, "language": "en"}})
    assert rows(doc, now, may_alerts=False) == {"Admin settings": "Language"}
    both = "Language, Alert when the bot is offline"
    assert rows(doc, now, may_alerts=True) == {"Admin settings": both}


def test_the_look_names_colours_and_logo_when_they_differ() -> None:
    now = setup(profile=document(**LOOK), logo=b"<svg/>")
    assert rows(document(**LOOK), now, new_logo=b"<svg/>") == {}
    other = document(theme={"colors": {"primary": "#ff0000"}}, logos=LOOK["logos"])
    assert rows(other, now, new_logo=b"<svg/>") == {"Look": "Colours and fonts"}
    assert rows(document(**LOOK), now, new_logo=b"<svg other/>") == {"Look": "Logo"}
    assert rows(document(), now) == {"Look": "Colours and fonts, logo"}


def test_before_any_load_the_profile_s_look_is_named() -> None:
    assert rows(document(**LOOK), setup(), new_logo=b"<svg/>") == {
        "Look": "Colours and fonts, logo"
    }


def test_sounds_are_named_when_they_differ() -> None:
    now = setup(profile=document(sounds={"chime": "assets/sounds/chime.wav"}))
    assert rows(document(), now) == {"Sounds": "The profile's sounds"}


def test_an_undeclared_setting_is_named_in_words_not_by_its_key() -> None:
    doc = document(settings={"screen": {"rotation_seconds": 20}})
    assert dict(replaces(doc, setup(), {})) == {"Screens settings": "Rotation seconds"}


def test_a_setting_at_its_default_is_no_change_whether_stored_or_not() -> None:
    declared = {"admin": [Setting("language", "string", "Language", "en", ("en", "fi"))]}
    doc = document(settings={"admin": {"language": "en"}})
    assert dict(replaces(doc, setup(), declared)) == {}
    left_out = document(settings={"admin": {}})
    now = setup(settings={"admin": {"language": "en"}})
    assert dict(replaces(left_out, now, declared)) == {}
