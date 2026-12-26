"""Texts per language (#1601; D13 A of docs/briefs/step-14-hardening.md): each module keeps its
texts in one JSON file per language (`en.json`, `fi.json`, keys by page), and this reads them.
The twin of kit-ts's i18n.ts: the same file shape, the same plural forms, the same formats.

A message is plain text with `{name}` for a value, or an ICU plural:
`{n, plural, =0 {none} one {# seat} other {# seats}}`, `#` being the number in the language's
format. English is the catalog's floor: a text missing in Finnish reads in English, logged once,
never as its key (E13 A); a key with no English text is a bug the module's tests catch."""

from __future__ import annotations

import json
import logging
import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

log = logging.getLogger("lanstage.kit.i18n")

LANGUAGES = ("en", "fi")
"""What admin's `language` setting offers, English first (contracts/admin.md)."""
COOKIE = "lanstage_lang"
"""A browser's own choice (D15 A): every module's attendee pages read it; Notify's Language page
sets it, and keeps a member's choice with the person too, for their alerts."""

_said: set[tuple[str, str, str]] = set()


def choice_of(value: Any) -> str | None:
    """A language someone chose, or None for "follow the event" or anything else."""
    return value if value in LANGUAGES else None


def language_of(value: Any) -> str:
    """The event's language as admin's setting holds it; English for anything else."""
    return choice_of(value) or "en"


def page_language(event: Any, *, own: Any = None) -> str:
    """The language a person reads the attendee pages in: their own choice, else the event's."""
    return choice_of(own) or language_of(event)


def _local(value: datetime, time_zone: str) -> datetime:
    try:
        zone = ZoneInfo(time_zone)
    except (ZoneInfoNotFoundError, ValueError):
        zone = ZoneInfo("UTC")
    return value.astimezone(zone)


FI_DAYS = ("ma", "ti", "ke", "to", "pe", "la", "su")


def clock(value: datetime, time_zone: str, lang: str) -> str:
    """The time of day: "20.30" in Finnish, "20:30" in English. Texts add Finnish "klo"."""
    moment = _local(value, time_zone)
    return f"{moment:%H.%M}" if lang == "fi" else f"{moment:%H:%M}"


def day(value: datetime, time_zone: str, lang: str) -> str:
    """The day: "la 14.11." in Finnish, "Sat 14 Nov" in English."""
    moment = _local(value, time_zone)
    if lang == "fi":
        return f"{FI_DAYS[moment.weekday()]} {moment.day}.{moment.month}."
    return f"{moment:%a} {moment.day} {moment:%b}"


def number(value: float, lang: str) -> str:
    """A number: "1 234,5" in Finnish (a no-break space between thousands), "1,234.5" in English."""
    text = f"{value:,}" if isinstance(value, int) else f"{value:,.10f}".rstrip("0").rstrip(".")
    if lang == "fi":
        return text.replace(",", "\u00a0").replace(".", ",")
    return text


# Names are ASCII in both kits: Python's \w matches ä and JavaScript's does not.
PLURAL = re.compile(r"\{([A-Za-z0-9_]+), plural,")
VALUE = re.compile(r"\{([A-Za-z0-9_]+)\}")
FORM = re.compile(r"\s*(=\d+|zero|one|two|few|many|other)\s*\{")


def _closing(text: str, start: int) -> int:
    """The index of the brace that closes the one opened just before `start`."""
    depth = 1
    for i in range(start, len(text)):
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                return i
    raise ValueError(f"unclosed brace in {text!r}")


def _plural(body: str, n: Any, lang: str) -> str:
    forms: dict[str, str] = {}
    at = 0
    while (m := FORM.match(body, at)) is not None:
        end = _closing(body, m.end())
        forms[m.group(1)] = body[m.end() : end]
        at = end + 1
    exact = forms.get(f"={n}")
    # English and Finnish both tell one from many, and nothing else.
    form = exact if exact is not None else forms.get("one" if n == 1 else "other", "")
    return form.replace("#", number(n, lang) if isinstance(n, int | float) else str(n))


def render(message: str, values: Mapping[str, Any], lang: str) -> str:
    """`message` with its values filled in, plurals first."""
    out = []
    at = 0
    while (m := PLURAL.search(message, at)) is not None:
        out.append(message[at : m.start()])
        end = _closing(message, m.end())
        out.append(_plural(message[m.end() : end], values.get(m.group(1), 0), lang))
        at = end + 1
    out.append(message[at:])
    text = "".join(out)
    return VALUE.sub(lambda m: str(values.get(m.group(1), m.group(0))), text)


def placeholders(message: str) -> set[str]:
    """The values `message` takes: each plural's number and every `{name}`, inside its forms too.
    A form itself (`=0 {none}`) is text, so one word there is no placeholder (#1604)."""
    found: set[str] = set()
    rest = []
    at = 0
    while (m := PLURAL.search(message, at)) is not None:
        rest.append(message[at : m.start()])
        found.add(m.group(1))
        end = _closing(message, m.end())
        body, inner = message[m.end() : end], 0
        while (f := FORM.match(body, inner)) is not None:
            close = _closing(body, f.end())
            found |= placeholders(body[f.end() : close])
            inner = close + 1
        at = end + 1
    rest.append(message[at:])
    return found | set(VALUE.findall("".join(rest)))


@dataclass(frozen=True)
class Words:
    """One language's texts: `words("now.title")`, `words("now.until", time="20.30")`."""

    catalog: Catalog
    lang: str

    def __call__(self, key: str, **values: Any) -> str:
        own = self.catalog.texts.get(self.lang, {}).get(key)
        if own is None:
            english = self.catalog.texts["en"][key]  # a KeyError: no such text at all
            if self.lang != "en" and (self.catalog.name, self.lang, key) not in _said:
                _said.add((self.catalog.name, self.lang, key))
                log.warning("text %s has no %s, shown in English", key, self.lang)
            own = english
        return render(own, values, self.lang)

    def clock(self, value: datetime, time_zone: str) -> str:
        return clock(value, time_zone, self.lang)

    def day(self, value: datetime, time_zone: str) -> str:
        return day(value, time_zone, self.lang)

    def number(self, value: float) -> str:
        return number(value, self.lang)


@dataclass(frozen=True)
class Catalog:
    """A module's or package's texts, by language and key."""

    texts: Mapping[str, Mapping[str, str]]
    name: str = ""

    @classmethod
    def load(cls, folder: Path) -> Catalog:
        """Every `<language>.json` in `folder`; `en.json` must be there."""
        texts = {
            lang: json.loads((folder / f"{lang}.json").read_text(encoding="utf-8"))
            for lang in LANGUAGES
            if (folder / f"{lang}.json").is_file()
        }
        if "en" not in texts:
            raise FileNotFoundError(folder / "en.json")
        return cls(texts, str(folder))

    def words(self, lang: Any) -> Words:
        return Words(self, language_of(lang))

    def missing(self, lang: str) -> list[str]:
        """English texts with no text in `lang`, in the English file's order."""
        own = self.texts.get(lang, {})
        return [k for k in self.texts["en"] if k not in own]

    def problems(self, lang: str) -> list[str]:
        """What the coverage check refuses: a missing or empty text, a text English does not
        have, or other placeholders than the English one's."""
        en, own = self.texts["en"], self.texts.get(lang, {})
        out = [f"{k}: no {lang} text" for k in self.missing(lang)]
        out += [f"{k}: empty" for k, v in own.items() if not str(v).strip()]
        out += [f"{k}: not an English text" for k in own if k not in en]
        for k, v in own.items():
            if k in en and placeholders(v) != placeholders(en[k]):
                out.append(f"{k}: placeholders {sorted(placeholders(v))}, English has "
                           f"{sorted(placeholders(en[k]))}")  # fmt: skip
        return out
