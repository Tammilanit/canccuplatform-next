"""The bot's words (#1607; D14 B, D15 A of docs/briefs/step-14-hardening.md): one catalog per
language, `i18n/en.json` and `i18n/fi.json` beside this file, read with the kit's helper. What the
bot posts in the event's Discord speaks the event's language; an answer only one person sees
speaks that person's own choice, else the event's (speech.py). Crew alerts and the platform's
messages stay English, like the organiser pages. Commands keep their names; their descriptions
carry Discord's Finnish variant (`both`). The wording of the kind "no" answers is mockup 07's of
the step 6 brief; "not connected" is the product owner's final one: what to do, and who can."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from lanstage_kit import i18n

LANGUAGES = i18n.LANGUAGES
CATALOG = i18n.Catalog.load(Path(__file__).resolve().parent / "i18n")


def words(lang: str) -> i18n.Words:
    return CATALOG.words(lang)


def text(key: str, lang: str, **values: Any) -> str:
    return CATALOG.words(lang)(key, **values)


def both(key: str) -> dict[str, str]:
    """One text in every language, for what Discord localises itself (a command's description)."""
    return {lang: CATALOG.texts[lang][key] for lang in LANGUAGES if key in CATALOG.texts[lang]}


def pick(by_language: dict[str, str], lang: str) -> str:
    """A text given in each language (a command's right or error in words), English when it has
    no other."""
    return by_language.get(lang) or by_language["en"]
