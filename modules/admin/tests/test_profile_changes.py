"""What a profile load replaces, part by part, in words (#748; the admin control room brief,
sheet 09 C, U8)."""

from __future__ import annotations

from typing import Any

from lanstage_admin.declarations import Setting
from lanstage_admin.profile_changes import Setup, replaces

DECLARED = {
    "screen": [
        Setting("rotation_seconds", "integer", "Seconds per page"),
        Setting("offline_after_seconds", "integer", "Screen offline after (seconds)", 45),
        Setting("web_allowlist", "list", "Web pages allowed (https:// origins)", []),
        Setting("ticker_appearance", "string", "Ticker look", "default"),
    ],
    "pizza": [
        Setting("ordering_open", "boolean", "Ordering open", True),
        Setting("settle_to_payer", "boolean", "Settle to the payer", False),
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
    base: dict[str, Any] = {
        "profile": None,
        "settings": {},
        "zone": "UTC",
        "logos": {},
        "sounds": {},
    }
    return Setup(**(base | more))


def rows(doc: dict[str, Any], now: Setup, **kw: Any) -> dict[str, str]:
    return dict(replaces(doc, now, DECLARED, **kw))


def test_a_setting_that_changes_is_named_under_its_part() -> None:
    doc = document(settings={"screen": {"rotation_seconds": 20}})
    now = setup(settings={"screen": {"rotation_seconds": 15}})
    assert rows(doc, now) == {"Screens settings": "Seconds per page: 15 becomes 20"}


def test_a_setting_the_profile_leaves_out_goes_back_to_its_default_and_is_named() -> None:
    doc = document(settings={"pizza": {"ordering_open": True}})
    now = setup(settings={"pizza": {"ordering_open": True, "settle_to_payer": True}})
    assert rows(doc, now) == {"Food settings": "Settle to the payer: on becomes off"}


def test_settings_that_stay_the_same_are_not_listed() -> None:
    doc = document(settings={"screen": {"rotation_seconds": 15}})
    now = setup(settings={"screen": {"rotation_seconds": 15}})
    assert rows(doc, now) == {}


def test_many_changed_settings_are_counted_past_three() -> None:
    labels = [f"key_{n}" for n in range(5)]
    declared = {"screen": [Setting(k, "integer", f"Label {k[-1]} (minutes)", 0) for k in labels]}
    doc = document(settings={"screen": {k: 1 for k in labels}})
    got = dict(replaces(doc, setup(), declared))
    shown = "; ".join(f"Label {n}: 0 becomes 1 minutes" for n in range(3))
    assert got == {"Screens settings": f"{shown} and 2 more"}


def test_the_time_zone_says_what_it_becomes() -> None:
    doc = document(settings={"admin": {"timezone": "Europe/Helsinki"}})
    assert rows(doc, setup(zone="UTC")) == {"Time zone": "UTC becomes Europe / Helsinki"}
    assert rows(doc, setup(zone="Europe/Helsinki")) == {}


def test_alert_settings_are_kept_for_someone_without_the_alert_right() -> None:
    doc = document(settings={"admin": {"alerts_bot_offline": False, "language": "fi"}})
    now = setup(settings={"admin": {"alerts_bot_offline": True, "language": "en"}})
    assert rows(doc, now, may_alerts=False) == {"Admin settings": "Language: en becomes fi"}
    both = "Language: en becomes fi; Alert when the bot is offline: on becomes off"
    assert rows(doc, now, may_alerts=True) == {"Admin settings": both}


def test_the_look_names_colours_and_logo_when_they_differ() -> None:
    now = setup(profile=document(**LOOK), logos={"main": "a1"})
    assert rows(document(**LOOK), now, new_logos={"main": "a1"}) == {}
    other = document(theme={"colors": {"primary": "#ff0000"}}, logos=LOOK["logos"])
    assert rows(other, now, new_logos={"main": "a1"}) == {"Look": "Colours and fonts"}
    assert rows(document(**LOOK), now, new_logos={"main": "b2"}) == {"Look": "Logo"}
    assert rows(document(), now) == {"Look": "Colours and fonts, logo"}


def test_any_logo_role_whose_file_differs_is_the_logo() -> None:
    now = setup(profile=document(**LOOK), logos={"main": "a1", "small": "c3"})
    assert rows(document(**LOOK), now, new_logos={"main": "a1", "small": "d4"}) == {"Look": "Logo"}
    assert rows(document(**LOOK), now, new_logos={"main": "a1"}) == {"Look": "Logo"}


def test_before_any_load_the_profile_s_look_is_named() -> None:
    assert rows(document(**LOOK), setup(), new_logos={"main": "a1"}) == {
        "Look": "Colours and fonts, logo"
    }


def test_sounds_are_named_when_they_differ() -> None:
    now = setup(sounds={"chime": "a1"})
    assert rows(document(), now) == {"Sounds": "The profile's sounds"}
    assert rows(document(), now, new_sounds={"chime": "a1"}) == {}


def test_a_sound_with_other_bytes_at_the_same_path_is_named() -> None:
    sounds = {"chime": "assets/sounds/chime.wav"}
    now = setup(profile=document(sounds=sounds), sounds={"chime": "a1"})
    doc = document(sounds=sounds)
    assert rows(doc, now, new_sounds={"chime": "b2"}) == {"Sounds": "The profile's sounds"}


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


def test_a_plain_value_says_what_it_becomes_with_its_unit_once() -> None:
    doc = document(settings={"screen": {"offline_after_seconds": 90}})
    now = setup(settings={"screen": {"offline_after_seconds": 60}})
    assert rows(doc, now) == {"Screens settings": "Screen offline after: 60 becomes 90 seconds"}


def test_a_value_left_out_says_its_default_and_a_choice_says_its_value() -> None:
    doc = document(settings={"screen": {"ticker_appearance": "broadcast"}})
    now = setup(settings={"screen": {"offline_after_seconds": 60}})
    assert rows(doc, now) == {
        "Screens settings": "Screen offline after: 60 becomes 45 seconds; "
        "Ticker look: default becomes broadcast"
    }


def test_a_list_or_a_long_text_is_named_without_its_values() -> None:
    doc = document(settings={"screen": {"web_allowlist": ["https://a.example"]}})
    assert rows(doc, setup()) == {"Screens settings": "Web pages allowed (https:// origins)"}
    long = "A note far longer than anyone reads in a list of what a load replaces"
    doc = document(settings={"screen": {"ticker_appearance": long}})
    assert rows(doc, setup()) == {"Screens settings": "Ticker look"}
