"""Texts per language (#1601, D13 A): one catalog file per language, plurals, the formats of times,
dates and numbers, the person's own choice over the event's, and a missing Finnish text."""

from __future__ import annotations

import json
import logging
from datetime import UTC, datetime
from pathlib import Path

import pytest

from lanstage_kit import i18n

TEXTS = {
    "en": {
        "now.title": "Now",
        "now.until": "until {time}",
        "now.people": "{n, plural, one {# person} other {# people}}",
        "now.only_en": "Only in English",
        "now.seats": "{n, plural, =0 {No seats} one {One seat} other {# seats}} left",
    },
    "fi": {
        "now.title": "Nyt",
        "now.until": "klo {time} asti",
        "now.people": "{n, plural, one {# henkilö} other {# henkilöä}}",
        "now.seats": "{n, plural, =0 {Ei paikkoja} one {Yksi paikka} other {# paikkaa}} jäljellä",
    },
}


def _catalog(tmp_path: Path) -> i18n.Catalog:
    for lang, texts in TEXTS.items():
        (tmp_path / f"{lang}.json").write_text(json.dumps(texts), encoding="utf-8")
    return i18n.Catalog.load(tmp_path)


def test_words_in_each_language(tmp_path: Path) -> None:
    catalog = _catalog(tmp_path)
    assert catalog.words("en")("now.title") == "Now"
    assert catalog.words("fi")("now.title") == "Nyt"
    assert catalog.words("fi")("now.until", time="20.55") == "klo 20.55 asti"


def test_an_unknown_language_reads_english(tmp_path: Path) -> None:
    assert _catalog(tmp_path).words("sv")("now.title") == "Now"
    assert _catalog(tmp_path).words("sv").lang == "en"


def test_plurals(tmp_path: Path) -> None:
    en, fi = _catalog(tmp_path).words("en"), _catalog(tmp_path).words("fi")
    assert en("now.people", n=1) == "1 person"
    assert en("now.people", n=5) == "5 people"
    assert fi("now.people", n=1) == "1 henkilö"
    assert fi("now.people", n=1500) == "1\u00a0500 henkilöä"
    assert fi("now.seats", n=0) == "Ei paikkoja jäljellä"
    assert en("now.seats", n=1) == "One seat left"
    assert en("now.seats", n=3) == "3 seats left"


def test_a_missing_finnish_text_reads_english_and_is_logged_once(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    fi = _catalog(tmp_path).words("fi")
    with caplog.at_level(logging.WARNING, logger="lanstage.kit.i18n"):
        assert fi("now.only_en") == "Only in English"
        assert fi("now.only_en") == "Only in English"
    said = [r for r in caplog.records if r.name == "lanstage.kit.i18n"]
    assert len(said) == 1
    assert "now.only_en" in said[0].getMessage()


def test_a_key_in_no_language_is_a_bug(tmp_path: Path) -> None:
    with pytest.raises(KeyError):
        _catalog(tmp_path).words("fi")("now.nothing")


def test_missing_lists_english_texts_without_a_finnish_one(tmp_path: Path) -> None:
    assert _catalog(tmp_path).missing("fi") == ["now.only_en"]


def test_problems_name_a_placeholder_that_differs(tmp_path: Path) -> None:
    catalog = i18n.Catalog(
        {"en": {"a.b": "until {time}", "a.c": "x"}, "fi": {"a.b": "klo {aika}", "a.d": "y"}}
    )
    said = catalog.problems("fi")
    assert any("a.b" in p and "time" in p for p in said)
    assert any("a.c" in p for p in said)
    assert any("a.d" in p for p in said)


def test_a_one_word_plural_form_is_no_placeholder() -> None:
    # #1604: `{none}` is a plural form, not a value; Finnish's two words there are as right.
    en = "{n, plural, =0 {none} one {# seat} other {# seats}} for {who}"
    assert i18n.placeholders(en) == {"n", "who"}
    assert i18n.placeholders("{n, plural, =0 {ei yhtään} one {# paikka} other {# paikkaa}} {who}") == {"n", "who"}  # fmt: skip
    assert i18n.placeholders("{n, plural, one {{who} and # more} other {x}}") == {"n", "who"}
    assert i18n.placeholders("{päivä}") == set()  # a name is ASCII in both kits


SAT = datetime(2026, 11, 14, 18, 30, tzinfo=UTC)  # 20.30 in Helsinki


def test_times_dates_and_numbers_by_language() -> None:
    assert i18n.clock(SAT, "Europe/Helsinki", "fi") == "20.30"
    assert i18n.clock(SAT, "Europe/Helsinki", "en") == "20:30"
    assert i18n.day(SAT, "Europe/Helsinki", "fi") == "la 14.11."
    assert i18n.day(SAT, "Europe/Helsinki", "en") == "Sat 14 Nov"
    assert i18n.number(1234.5, "fi") == "1\u00a0234,5"
    assert i18n.number(1234.5, "en") == "1,234.5"
    assert i18n.number(7, "fi") == "7"


@pytest.mark.parametrize(
    ("event", "own", "expected"),
    [
        ("fi", None, "fi"),
        ("en", None, "en"),
        (None, None, "en"),
        ("de", None, "en"),
        ("fi", "en", "en"),
        ("en", "fi", "fi"),
        ("fi", "follow", "fi"),
        ("fi", "xx", "fi"),
    ],
)
def test_the_own_choice_wins_over_the_events(event: object, own: object, expected: str) -> None:
    assert i18n.page_language(event, own=own) == expected


def test_choice_of_keeps_only_a_language() -> None:
    assert i18n.choice_of("fi") == "fi"
    assert i18n.choice_of("en") == "en"
    assert i18n.choice_of("") is None
    assert i18n.choice_of("follow") is None
    assert i18n.choice_of(None) is None


def test_the_page_says_its_language() -> None:
    from lanstage_kit import ui

    assert ui.document("Nyt", "<p>Nyt</p>", lang="fi").startswith('<!doctype html><html lang="fi">')
    assert '<html lang="en">' in ui.document("Now", "<p>Now</p>")
    assert ui.time_label(SAT, "Europe/Helsinki", "fi") == "20.30"
    assert ui.day_label(SAT, "Europe/Helsinki", "fi") == "la 14.11."
    assert ui.day_label(SAT, "Europe/Helsinki") == "Sat 14 Nov"


def test_the_front_door_speaks_the_pages_language() -> None:
    from lanstage_kit import ui

    event = ui.EventInfo(
        name="Demo Event",
        starts_at="2026-11-14T10:00:00Z",
        ends_at="2026-11-15T14:00:00Z",
        time_zone="Europe/Helsinki",
        status="live",
    )
    fi = ui.front_page("Tervetuloa", "<p>x</p>", event=event, privacy="/p", lang="fi")
    assert '<html lang="fi">' in fi
    assert ">Tietosuoja</a>" in fi
    assert "la 14.11. \u2013 su 15.11." in fi and ">Käynnissä<" in fi
    en = ui.front_page("Welcome", "<p>x</p>", event=event, privacy="/p")
    assert ">Privacy</a>" in en and "Sat 14 \u2013 Sun 15 Nov" in en and ">Live<" in en


def test_the_kits_own_texts_are_all_in_finnish() -> None:
    """The coverage check (D16 A) for the kit's own words on visitors' pages."""
    from lanstage_kit.ui_base import KIT_TEXTS

    assert KIT_TEXTS.problems("fi") == []
