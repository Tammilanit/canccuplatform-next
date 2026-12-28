"""The Settings form of sheet 4: grouped cards, "Was 45.", the save bar and "Couldn't save"."""

from __future__ import annotations

import re
from typing import Any

import pytest
from conftest import World, owner_and_member
from lanstage_kit import tenant_scope

from lanstage_admin.declarations import DeclarationError, _groups, _parse
from lanstage_admin.forms import field_html

ORIGIN = {"origin": "https://admin.example.test"}
SCREEN = "/admin/settings/screen"


async def screen_form(world: World, caplog: pytest.LogCaptureFixture) -> Any:
    owner, _ = await owner_and_member(world, caplog)
    with tenant_scope("demo"):
        await world.service.put_settings("screen", 0, {"offline_after_seconds": 45}, "u1")
    return world.browser(owner)


def field_of(text: str, key: str) -> str:
    """The markup of one field, from its label to the next field."""
    start = text.index(f"for=lanstage-field-{key}>")
    end = text.find('<div class="lanstage-field', start)
    return text[start : end if end > 0 else None]


async def test_fields_come_in_their_groups_with_a_save_bar(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await screen_form(world, caplog)
    text = (await browser.get(SCREEN)).text
    titles = re.findall(r'<h2 class="lanstage-card__title">([^<]+)</h2>', text)
    assert titles == [
        "Playing",
        # The screens' times (#1486): each a box with its unit, grouped under plain names.
        "Turns and pages",
        "Coming up",
        "Motion",
        "When the network is slow",
        "Web pages",
        # Food's one switch is in Big moments, beside "Pizza is here" (#1698).
        "Big moments, full screen first",
        # The marks' limits and switches, and one switch per kind of milestone (#1497).
        "Marks and milestones",
        "Timed takeovers",
        # The right column's card, after the form (#1240, r5-08a).
        "What the hall sees",
    ]
    assert '<p class="lanstage-card__desc">How long a screen waits before it says so.</p>' in text
    # Each setting once, in its group's card.
    assert text.count("name=offline_after_seconds") == 1
    marks = text[text.index(">Marks and milestones<") : text.index(">Timed takeovers<")]
    for key in ("busy_mark", "busy_mark_people", "rush_mark_people", "milestone_game"):
        assert f"name={key}" in marks, key
    turns = text[text.index(">Turns and pages<") : text.index(">Coming up<")]
    for key in ("box_turn_seconds", "hero_turn_seconds", "page_seconds", "news_seconds"):
        assert f"name={key}" in turns, key
    coming = text[text.index(">Coming up<") : text.index(">Motion<")]
    for key in (
        "chip_lead_minutes",
        "lower_third_lead_minutes",
        "lower_third_seconds",
        "spotlight_lead_minutes",
    ):
        assert f"name={key}" in coming, key
    big = text[
        text.index(">Big moments, full screen first<") : text.index(">Marks and milestones<")
    ]
    for key in ("food_full_minutes", "milestone_minutes", "tourney_hot_seconds"):
        assert f"name={key}" in big, key
    assert "name=food_holder_names" in big
    network = text[text.index("When the network is slow") : text.index(">Web pages<")]
    assert "name=heartbeat_seconds" in network and "name=offline_after_seconds" in network
    # Two numbers share a row, as the sheet pairs them.
    assert (
        '<div class="lanstage-form__row"><div class="lanstage-field">'
        '<div class="lanstage-field__labelrow"><label' in network
    )
    # The saved value is on the control; "Was" waits hidden until the control differs.
    offline = field_of(text, "offline_after_seconds")
    assert 'value="45" data-lanstage-was="45"' in offline
    assert "data-lanstage-was-hint hidden>Was 45.</p>" in offline
    why = "Use a whole number from 15 to 300."
    assert f'data-lanstage-error="{why}" hidden>{why}</p>' in offline
    assert '<div class="lanstage-savebar" data-lanstage-savebar>' in text
    assert 'href="/admin/settings/screen" data-lanstage-undo>Undo</a>' in text
    assert "data-lanstage-save>Save</button>" in text
    assert 'src="/admin/static/settings.js"' in text
    assert (await browser.get("/admin/static/settings.js")).status_code == 200
    # Wide enough for what the hall sees beside the form (#1240); a part without it stays narrow.
    assert "lanstage-main--narrow" not in text
    assert "lanstage-main--narrow" in (await browser.get("/admin/settings/agenda")).text


async def test_a_refused_save_keeps_what_was_typed(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await screen_form(world, caplog)
    r = await browser.post(
        SCREEN,
        # As the form sends it: a ticked box says "on", an unticked one is left out.
        data={
            "settings_version": "1",
            "offline_after_seconds": "3",
            "progress_bars": "on",
            "follow_the_day": "on",
            "stage_art": "on",
            "food_holder_names": "on",
            "busy_mark": "on",
            "rush_mark": "on",
            "milestone_online": "on",
            "milestone_hours": "on",
            "milestone_in_voice": "on",
            "milestone_game": "on",
        },
        headers=ORIGIN,
    )
    assert r.status_code == 400
    assert "Couldn&#x27;t save" in r.text
    # The setting by its label, never its key.
    assert "Mark offline after must be from 15 up to 300." in r.text
    offline = field_of(r.text, "offline_after_seconds")
    assert 'value="3" data-lanstage-was="45"' in offline
    assert "data-lanstage-was-hint>Was 45.</p>" in offline
    assert "data-lanstage-count>1 change not saved</span>" in r.text
    assert "data-lanstage-save>Save again</button>" in r.text
    with tenant_scope("demo"):
        stored = await world.service.get_settings("screen")
    assert stored["values"] == {"offline_after_seconds": 45}


async def test_a_conflict_compares_with_what_is_saved_now(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await screen_form(world, caplog)
    with tenant_scope("demo"):
        await world.service.put_settings("screen", 1, {"offline_after_seconds": 60}, "u2")
    form = {
        "settings_version": "1",
        "offline_after_seconds": "30",
        "progress_bars": "on",
        "follow_the_day": "on",
        "stage_art": "on",
        "food_holder_names": "on",
        "busy_mark": "on",
        "rush_mark": "on",
        "milestone_online": "on",
        "milestone_hours": "on",
        "milestone_in_voice": "on",
        "milestone_game": "on",
    }
    r = await browser.post(SCREEN, data=form, headers=ORIGIN)
    assert r.status_code == 409 and "Someone else saved these settings" in r.text
    assert "name=settings_version value=2>" in r.text
    assert 'value="30" data-lanstage-was="60"' in field_of(r.text, "offline_after_seconds")
    # Save again saves over what is saved now.
    r = await browser.post(SCREEN, data={**form, "settings_version": "2"}, headers=ORIGIN)
    assert r.status_code == 303 and r.headers["location"].endswith("?saved=1")
    text = (await browser.get(r.headers["location"])).text
    assert "<div data-lanstage-saved>" in text and "data-lanstage-failed" not in text


async def test_a_conflict_keeps_only_the_fields_the_user_changed(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await screen_form(world, caplog)
    text = (await browser.get(SCREEN)).text
    # The form posts the values it was built from, so the server can tell what the user changed.
    assert '<input type=hidden name="was.offline_after_seconds" value="45">' in text
    assert '<input type=hidden name="was.progress_bars" value="on">' in text
    with tenant_scope("demo"):
        await world.service.put_settings(
            "screen", 1, {"offline_after_seconds": 45, "heartbeat_seconds": 20}, "u2"
        )
    # The user changed only "Mark offline after"; the heartbeat goes as the page had it (15).
    bases = dict(re.findall(r'name="(was\.[a-z_]+)" value="([^"]*)"', text))
    form = {
        **bases,
        **dict(re.findall(r'name=([a-z_]+) value="([^"]*)" data-lanstage-was', text)),
        "settings_version": "1",
        "offline_after_seconds": "30",
        "progress_bars": "on",
        "follow_the_day": "on",
        "stage_art": "on",
        "food_holder_names": "on",
        "busy_mark": "on",
        "rush_mark": "on",
        "milestone_online": "on",
        "milestone_hours": "on",
        "milestone_in_voice": "on",
        "milestone_game": "on",
    }
    assert form["heartbeat_seconds"] == bases["was.heartbeat_seconds"] == "15"
    r = await browser.post(SCREEN, data=form, headers=ORIGIN)
    assert r.status_code == 409
    # What the user changed is kept; the rest shows what someone else saved, unchanged.
    assert 'value="30" data-lanstage-was="45"' in field_of(r.text, "offline_after_seconds")
    assert 'value="20" data-lanstage-was="20"' in field_of(r.text, "heartbeat_seconds")
    assert '<input type=hidden name="was.heartbeat_seconds" value="20">' in r.text
    assert "data-lanstage-count>1 change not saved</span>" in r.text


async def test_a_refused_save_on_a_stale_version_compares_with_what_is_saved_now(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    # Refused for a bad value while someone else saved: the form is re-based as after a conflict,
    # so a later Save again never puts back the other person's value.
    browser = await screen_form(world, caplog)
    text = (await browser.get(SCREEN)).text
    with tenant_scope("demo"):
        await world.service.put_settings(
            "screen", 1, {"offline_after_seconds": 45, "heartbeat_seconds": 20}, "u2"
        )
    bases = dict(re.findall(r'name="(was\.[a-z_]+)" value="([^"]*)"', text))
    form = {
        **bases,
        **dict(re.findall(r'name=([a-z_]+) value="([^"]*)" data-lanstage-was', text)),
        "settings_version": "1",
        "offline_after_seconds": "3",
        "progress_bars": "on",
        "follow_the_day": "on",
        "stage_art": "on",
        "food_holder_names": "on",
        "busy_mark": "on",
        "rush_mark": "on",
        "milestone_online": "on",
        "milestone_hours": "on",
        "milestone_in_voice": "on",
        "milestone_game": "on",
    }
    r = await browser.post(SCREEN, data=form, headers=ORIGIN)
    assert r.status_code == 400
    assert "Mark offline after must be from 15 up to 300." in r.text
    assert "name=settings_version value=2>" in r.text
    assert 'value="3" data-lanstage-was="45"' in field_of(r.text, "offline_after_seconds")
    assert 'value="20" data-lanstage-was="20"' in field_of(r.text, "heartbeat_seconds")
    assert '<input type=hidden name="was.heartbeat_seconds" value="20">' in r.text
    assert "data-lanstage-count>1 change not saved</span>" in r.text


def test_was_names_each_kind_in_words() -> None:
    [box, look, hosts] = _parse(
        "m",
        {
            "settings": [
                {"key": "bars", "type": "boolean", "default": True},
                {"key": "look", "type": "string", "choices": ["high_contrast", "minimal"]},
                {"key": "hosts", "type": "list"},
            ]
        },
    )
    assert "Was on.</p>" in field_html(box, False, True)
    assert 'data-lanstage-was=""' in field_html(box, False, False)
    assert "Was High contrast.</p>" in field_html(look, "minimal", "high_contrast")
    changed = field_html(hosts, ["a"], ["a", "b"])
    assert 'data-lanstage-was="a, b" data-lanstage-list' in changed and "Was a, b.</p>" in changed
    assert "Was empty.</p>" in field_html(hosts, ["a"], [])


def groups(*items: dict[str, Any]) -> list[str]:
    settings = _parse("m", {"settings": [{"key": k, "type": "string"} for k in ("a", "b")]})
    return [g.id for g in _groups("m", {"groups": list(items)}, settings)]


def test_every_setting_is_in_exactly_one_group() -> None:
    both = {"id": "g", "label": "G", "keys": ["a", "b"]}
    assert groups(both) == ["g"]
    with pytest.raises(DeclarationError, match=r"not grouped: \['b'\]"):
        groups({**both, "keys": ["a"]})
    with pytest.raises(DeclarationError, match=r"twice: \['a'\]"):
        groups(both, {"id": "h", "label": "H", "keys": ["a"]})
    with pytest.raises(DeclarationError, match=r"not declared: \['c'\]"):
        groups({**both, "keys": ["a", "b", "c"]})
    with pytest.raises(DeclarationError, match="unique"):
        groups({**both, "keys": ["a"]}, {**both, "keys": ["b"]})
    with pytest.raises(DeclarationError, match="needs a label"):
        groups({"id": "g", "keys": ["a", "b"]})
    with pytest.raises(DeclarationError, match="bad group"):
        groups({**both, "id": "Bad Id"})


def test_a_timing_strip_beside_a_field_names_its_value() -> None:
    """The small timing strip beside a hold's field (#1184, r5-08a): the full-screen part lit,
    the value as the field holds it, then what follows."""
    (s,) = _parse(
        "screen",
        {
            "settings": [
                {
                    "key": "food_full_minutes",
                    "type": "integer",
                    "min": 0,
                    "max": 30,
                    "label": "Full screen for (minutes)",
                    "default": 5,
                    "strip": [
                        {"text": "Full screen · {value}", "full": True},
                        {"text": "then its food box, until collected"},
                    ],
                }
            ]
        },
    )
    out = field_html(s, 7, 5)
    strip = re.search(r'<div class="lanstage-strip"[^>]*>(.*?)</div>', out)
    assert strip is not None
    assert strip.group(1) == (
        '<span class="lanstage-strip__part lanstage-strip__part--full">Full screen · '
        '<span data-lanstage-strip-value data-lanstage-strip-unit="min">7 min</span></span>'
        '<span class="lanstage-strip__part">then its food box, until collected</span>'
    )
    with pytest.raises(DeclarationError, match="strip"):
        _parse("screen", {"settings": [{"key": "x", "type": "integer", "strip": [{"full": True}]}]})


def test_a_group_shows_what_the_hall_sees() -> None:
    """Screens' big moments show, beside their fields, what the hall sees (#1184, r5-08a)."""
    from pathlib import Path

    from lanstage_admin.declarations import load_declarations
    from lanstage_admin.settings_form import settings_form

    screen = load_declarations(Path(__file__).resolve().parents[1] / "declarations")["screen"]
    moments = next(g for g in screen.groups if g.id == "big_moments")
    assert [p[1] for p in moments.previews] == ["poster", "dashboard", "final"]
    by_key = {s.key: s for s in screen.settings}
    for key in (
        "food_full_minutes",
        "milestone_full_seconds",
        "photo_pop_seconds",
        "takeover_opening_seconds",
        "takeover_final_minutes",
    ):
        assert any(full for _, full in by_key[key].strip), key
    html = settings_form(screen.settings, screen.groups, {}, {}, 1, "/settings/screen")
    # In the page's right column beside the form, a card of its own (#1240, r5-08a).
    assert "lanstage-card--previews" not in html
    assert html.startswith('<div class="lanstage-settings-layout"><form ')
    aside = re.search(
        r'</form><aside class="lanstage-card lanstage-previews">(.*)</aside></div>', html
    )
    assert aside is not None
    shown = aside.group(1)
    assert shown.startswith('<h2 class="lanstage-card__title">What the hall sees</h2>')
    # The frame's mini screens in the event's colours, drawn by the page itself: nothing heavy,
    # no live screen, picture, frame or script in the form.
    assert shown.count('<div class="lanstage-mini lanstage-mini--') == 3
    for heavy in ("<svg", "<img", "<iframe", "<video", "<script", "<link", "<object", "url("):
        assert heavy not in shown, heavy
    for words in ("Pizza is here!", "Collect at the info desk", "Pizza is here", "04:49"):
        assert words in shown, words
    # Each caption above its screen, which names it for a screen reader.
    assert (
        '<figure class="lanstage-previews__item"><figcaption>“Pizza is here”, first minute'
        '</figcaption><div class="lanstage-mini lanstage-mini--poster" role="img" '
        'aria-label="“Pizza is here”, first minute">'
    ) in shown
    # "Preview on a screen…" in the card, shown with or without edits (the save bar hides while
    # nothing changed), opening Screen studio's zones in a new tab so the edits stay (#1258).
    bar = html[html.index("data-lanstage-savebar") : html.index("</form>")]
    assert "data-lanstage-preview" not in bar
    assert shown.endswith(
        '<a class="lanstage-button lanstage-button--ghost" href="/admin/screen/zones" '
        'target="_blank"'
        ' rel="noopener" data-lanstage-preview>Preview on a screen…</a>'
    )
    # A form with no previews keeps its one column and has neither.
    plain = [g for g in screen.groups if not g.previews]
    alone = settings_form(screen.settings, plain, {}, {}, 1, "/settings/screen")
    assert alone.startswith("<form ")
    assert "lanstage-previews" not in alone and "data-lanstage-preview" not in alone
    with pytest.raises(DeclarationError, match="previews"):
        bad = [{"caption": "c", "look": "nope"}]
        _groups(
            "screen", {"groups": [{"id": "a", "label": "A", "keys": ["x"], "previews": bad}]}, []
        )
