import re
from pathlib import Path
from typing import Any

import pytest

from lanstage_admin.declarations import (
    DeclarationError,
    Setting,
    _parse,
    check_values,
    load_declarations,
)
from lanstage_admin.forms import field_html, from_form, label_parts
from lanstage_admin.service import BadSettings

DECL = Path(__file__).parents[1] / "declarations"


def parse(*settings: dict[str, Any]) -> list[Setting]:
    return _parse("m", {"settings": list(settings)})


def one(**kw: Any) -> list[Setting]:
    return parse({"key": "k", "type": "integer", **kw})


def test_shipped_declarations_load_with_contract_defaults() -> None:
    d = {m: decl.settings for m, decl in load_declarations(DECL).items()}
    assert {"admin", "agenda", "notify", "games"} <= set(d)
    agenda = {s.key: s for s in d["agenda"]}
    assert agenda["reminder_leads_minutes"].default == [30, 10]
    assert agenda["notify_channels"].choices == ("screen", "discord_channel", "discord_dm", "push")
    notify = {s.key: s for s in d["notify"]}
    assert (notify["hourly_cap"].min, notify["hourly_cap"].max) == (1, 60)
    assert notify["topics"].default is None
    assert notify["schedule_lead_minutes"].min is None
    games = {s.key: s for s in d["games"]}
    assert (games["surge_threshold"].min, games["surge_threshold"].max) == (2, 500)
    # The rising rule (#1263, U4 B): off, +2 or +4 within 10 minutes, +2 by default.
    rise = games["surge_rise"]
    assert (rise.type, rise.choices, rise.default) == ("string", ("off", "2", "4"), "2")


def test_pizza_last_call_matches_the_contract() -> None:
    # contracts/pizza.md, Settings: 1 to 60, 5 by default since #787. Admin's generic form shows
    # and fills in this default, so it must be pizza's own (#1332; it said 10).
    pizza = {s.key: s for s in load_declarations(DECL)["pizza"].settings}
    last_call = pizza["last_call_minutes"]
    assert (last_call.type, last_call.min, last_call.max, last_call.default) == (
        "integer",
        1,
        60,
        5,
    )


def test_screen_declaration_matches_the_contract() -> None:
    # contracts/screen.md, Settings: the bounds and defaults the screen module reads.
    screen = {s.key: s for s in load_declarations(DECL)["screen"].settings}
    bounded = {
        "heartbeat_seconds": (5, 60, 15),
        "offline_after_seconds": (15, 300, 45),
        "break_min_gap_seconds": (0, 3600, 60),
        "ready_timeout_seconds": (1, 30, 8),
        # The big moments' holds and the takeover arc (#1184, r5-08a).
        "food_full_minutes": (0, 30, 5),
        "milestone_full_seconds": (0, 300, 60),
        "photo_pop_seconds": (30, 120, 45),
        "takeover_opening_seconds": (0, 300, 90),
        "takeover_final_minutes": (0, 15, 5),
        "hot_game_seconds": (15, 300, 60),
        # Every time the hall sees (#1486; modules/screen/src/compose/times.ts).
        "box_turn_seconds": (5, 300, 15),
        "hero_turn_seconds": (15, 300, 45),
        "page_seconds": (4, 30, 8),
        "lower_third_seconds": (5, 60, 15),
        "news_seconds": (30, 600, 90),
        "chip_lead_minutes": (5, 180, 30),
        "lower_third_lead_minutes": (0, 60, 15),
        "spotlight_lead_minutes": (0, 30, 5),
        "milestone_minutes": (1, 30, 5),
        "tourney_hot_seconds": (0, 300, 60),
        # The living layout's calm (#1496): a shape changes at most once per this.
        "shape_min_minutes": (1, 60, 10),
        # The marks' limits (#1497, O7; modules/screen/src/compose/live-marks.ts).
        "busy_mark_people": (2, 100, 5),
        "rush_mark_people": (2, 500, 5),
        "rush_mark_minutes": (2, 30, 10),
    }
    for key, (low, high, default) in bounded.items():
        assert (screen[key].type, screen[key].min, screen[key].max) == ("integer", low, high)
        assert screen[key].default == default
    assert (screen["web_allowlist"].type, screen["web_allowlist"].default) == ("list", [])
    # The pop rule is about the photo's slot ending within 2 minutes of its arrival, not how
    # long it waits (contracts/screen.md, A new photo; #1258).
    pop_help = screen["photo_pop_seconds"].help
    assert "would end more than 2 minutes after it came" in pop_help
    assert "waits past" not in pop_help
    # Seconds per photo is the photo wall's own prop now (contracts/screen.md, Photos; sheet 16).
    assert "photo_dwell_seconds" not in screen
    assert (screen["progress_bars"].type, screen["progress_bars"].default) == ("boolean", True)
    appearances = ("default", "high_contrast", "minimal", "broadcast")
    assert screen["ticker_appearance"].choices == appearances
    assert screen["ticker_appearance"].default == "default"
    # The ticker's pace (#779): a choice, or pixels a second of a 1080p screen, which wins when set.
    assert screen["ticker_speed"].choices == ("slow", "normal", "fast")
    assert screen["ticker_speed"].default == "normal"
    pixels = screen["ticker_pixels_per_second"]
    assert (pixels.type, pixels.min, pixels.max, pixels.default) == ("integer", 0, 2000, 0)
    # A trailing "(…)" is read as the field's unit: the 0 rule lives in the help, not the label.
    assert label_parts(pixels)[1] == ""
    assert screen["ready_fallback_asset_id"].default == ""
    assert (screen["burn_in_drift"].type, screen["burn_in_drift"].default) == ("boolean", False)
    # The energy level and Follow the day (contracts/screen.md, Motion and burn-in drift).
    assert screen["motion_level"].choices == ("none", "calm", "lively", "party")
    assert screen["motion_level"].default == "lively"
    assert (screen["follow_the_day"].type, screen["follow_the_day"].default) == ("boolean", True)
    # The stage's game art (contracts/screen.md, The stage).
    assert (screen["stage_art"].type, screen["stage_art"].default) == ("boolean", True)
    # The food box names an order's holder unless the event says not to (#643, L8).
    holders = screen["food_holder_names"]
    assert (holders.type, holders.default) == ("boolean", True)
    # Each mark and each kind of milestone has its own switch, on by default (#1497, O7, U8).
    switches = (
        "busy_mark",
        "rush_mark",
        "milestone_online",
        "milestone_hours",
        "milestone_in_voice",
        "milestone_game",
    )
    for key in switches:
        assert (screen[key].type, screen[key].default) == ("boolean", True)
    assert set(screen) == set(bounded) | {
        "web_allowlist",
        "progress_bars",
        "ticker_appearance",
        "ticker_speed",
        "ticker_pixels_per_second",
        "ready_fallback_asset_id",
        "burn_in_drift",
        "motion_level",
        "follow_the_day",
        "stage_art",
        "food_holder_names",
        *switches,
    }


@pytest.mark.parametrize(
    "bad",
    [
        {"min": 5, "max": 1},
        {"min": 1, "max": 3, "default": 9},
        {"default": "x"},
        {"default": True},
        {"default": 1.5},
        {"choices": ["a"]},
    ],
)
def test_bad_integer_declarations(bad: dict[str, Any]) -> None:
    with pytest.raises(DeclarationError):
        one(**bad)


@pytest.mark.parametrize(
    "bad",
    [
        {"type": "string", "min": 1},
        {"type": "boolean", "max": 1},
        {"type": "list", "items": "integer", "choices": ["a"]},
        {"type": "list", "items": "string", "min": 1},
        {"type": "list", "items": "float"},
        {"type": "list", "items": "integer", "default": [0], "min": 1},
        {"type": "list", "items": "integer", "default": ["a"]},
        {"type": "list", "choices": ["a"], "default": ["b"]},
        {"type": "list", "default": "a"},
        {"type": "number", "min": 1},
        {"type": "boolean", "words": "wifi"},
        {"type": "boolean", "words": ["wifi", ""]},
        {"type": "boolean", "words": [1]},
    ],
)
def test_bad_other_declarations(bad: dict[str, Any]) -> None:
    with pytest.raises(DeclarationError):
        parse({"key": "k", **bad})


def test_a_setting_may_name_everyday_words_for_the_find() -> None:
    """#1605: the words people type for it ("wifi"), beside its label and group."""
    (s,) = parse({"key": "k", "type": "boolean", "words": ["wifi", "Wi-Fi"]})
    assert s.words == ("wifi", "Wi-Fi")
    assert parse({"key": "k", "type": "boolean"})[0].words == ()


def test_existing_list_still_string_items() -> None:
    (s,) = parse({"key": "k", "type": "list"})
    assert s.items == "string"
    assert check_values([s], {"k": ["a", "b"]}) is None
    assert check_values([s], {"k": [1]}) is not None


def test_integer_check_values() -> None:
    (s,) = one(min=1, max=10)
    assert check_values([s], {"k": 5}) is None
    for bad in (0, 11, 1.5, True, "5"):
        assert check_values([s], {"k": bad}) is not None


def test_integer_list_check_values() -> None:
    (s,) = parse({"key": "k", "type": "list", "items": "integer", "min": 1, "max": 1440})
    assert check_values([s], {"k": [30, 10]}) is None
    assert check_values([s], {"k": []}) is None
    for bad in ([0], [1441], [True], [1.5], ["3"], "3"):
        assert check_values([s], {"k": bad}) is not None


def test_choice_list_check_values() -> None:
    (s,) = parse({"key": "k", "type": "list", "choices": ["a", "b"]})
    assert check_values([s], {"k": ["a"]}) is None
    assert check_values([s], {"k": ["c"]}) is not None


def test_form_integer_input_and_parse() -> None:
    (s,) = one(min=1, max=60, default=6)
    h = field_html(s, None)
    assert "type=number" in h and "step=1" in h and "min=1" in h and "max=60" in h
    assert from_form([s], {"k": "7"}) == {"k": 7}
    for raw in ("7.5", "x"):
        with pytest.raises(BadSettings):
            from_form([s], {"k": raw})


def test_form_integer_list() -> None:
    (s,) = parse({"key": "k", "type": "list", "items": "integer", "default": [30, 10]})
    assert 'value="30, 10"' in field_html(s, None)
    assert from_form([s], {"k": "30, 5"}) == {"k": [30, 5]}
    with pytest.raises(BadSettings):
        from_form([s], {"k": "30, x"})


def test_screen_settings_speak_as_the_moments_pages_do() -> None:
    """Screens' settings say "main spot", as Moments does, and "the picture below" (#1717): no
    inner word (the hero, the fallback) in what the form shows. The find's words may keep them."""
    screen = load_declarations(DECL)["screen"]
    shown = [
        (s.key, text)
        for s in screen.settings
        for text in (s.label, s.short, s.help, *(t for t, _ in s.strip))
    ] + [(g.id, text) for g in screen.groups for text in (g.label, g.description)]
    inner = [(key, text) for key, text in shown if re.search(r"\bhero|fallback", text, re.I)]
    assert inner == []
    by_key = {s.key: s for s in screen.settings}
    assert by_key["hero_turn_seconds"].short == "Main spot turn"
    assert "(the main spot, never full screen)" in by_key["hot_game_seconds"].help
    assert by_key["ready_timeout_seconds"].help.endswith("shows the picture below.")
