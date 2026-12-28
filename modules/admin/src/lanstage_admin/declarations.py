"""Declared settings: one YAML file per module in the declarations directory.

```yaml
settings:
  - key: rotation_seconds     # lowercase snake_case, as in a profile
    type: number              # string | number | integer | boolean | list
    label: Rotation (seconds)
    short: Per slide          # optional: the form's label, where the full one is too long
    help: How long each slide stays.   # one line under the field: what it is for
    default: 15
  - key: ticker_look
    type: string
    choices: [a, b]           # optional, string settings only: a dropdown
    default: a
  - key: timezone
    type: string
    choices_from: timezones   # instead of choices: a list the platform knows (IANA zones)
    default: UTC
  - key: accent
    type: string
    format: color             # color (#rrggbb, a swatch) | url (http(s), with a preview)
                              # | discord_id (17-20 digits; a list of strings may take it too)
                              # | picture (an id of the event's picture in Screen's Content, or
                              #   empty: picked by looking at it, pictures.py)
    default: "#ff8800"
  - key: closed_note
    type: string
    example: Back at 18:00    # the empty field's placeholder: what to write
    words: [closing note]     # optional: everyday words the menu's find knows it by (#1605)
    default: ""
  - key: hourly_cap
    type: integer             # whole numbers only; a bool or float is refused
    min: 1                    # optional bounds, integer settings only
    max: 60
    default: 6
  - key: reminder_leads_minutes
    type: list
    items: integer            # string (default) | integer
    min: 1                    # bounds of each item, integer items only
    max: 1440
    default: [30, 10]
  - key: notify_channels
    type: list
    choices: [screen, push]   # allowed items, string items only
    default: [screen]
groups:                       # the form's cards, in order; every key in exactly one
  - id: playing               # lowercase snake_case, unique in the module
    label: Playing            # the card's heading
    description: What a screen does between slides.   # one line under it; may be left out
    keys: [rotation_seconds, hourly_cap]
  - id: reminders
    label: Reminders
    keys: [reminder_leads_minutes, notify_channels]
```

The groups are the `groups` of the settings answer (contracts/admin.md, Settings).

A label in a unit, "Rotation (seconds)", makes the field's unit; in seconds or minutes the form
offers quick picks of durations too.

A bad declaration fails at load, so a typo in a YAML file stops the module at
start instead of surfacing as a confusing 400 on some later save.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

from .zones import zone_names

KEY_RE = re.compile(r"^[a-z][a-z0-9_]{0,63}$")
TYPES = ("string", "number", "integer", "boolean", "list")
ITEM_TYPES = ("string", "integer")
CHOICE_LISTS = ("timezones",)
FORMATS = ("color", "url", "discord_id", "picture")
PREVIEW_LOOKS = ("poster", "dashboard", "final")
COLOR_RE = re.compile(r"#[0-9a-fA-F]{6}")
# A scheme, then a host: what a browser opens as a page. javascript: and bare names are refused.
URL_RE = re.compile(r"https?://[^\s/?#]+[^\s]*")
# A Discord account as the bot matches it: a bare snowflake, never a `<@id>` mention or a name.
DISCORD_ID_RE = re.compile(r"[0-9]{17,20}")


class DeclarationError(Exception):
    pass


@dataclass(frozen=True)
class Setting:
    key: str
    type: str
    label: str
    default: Any = None
    choices: tuple[str, ...] = ()
    min: int | None = None
    max: int | None = None
    items: str = "string"
    short: str = ""
    help: str = ""
    example: str = ""
    choices_from: str = ""
    format: str = ""
    # The form's small timing strip beside the field (#1184): each part's words, `{value}` the
    # field's value with its unit, and whether it is the full-screen part (drawn lit).
    strip: tuple[tuple[str, bool], ...] = ()
    # Everyday words people type to find it (#1605, the menu's find), beside its label and group.
    words: tuple[str, ...] = ()


@dataclass(frozen=True)
class Group:
    id: str
    label: str
    description: str
    keys: tuple[str, ...]
    # "What the hall sees" beside the card (#1184): each preview's caption and its look, a sketch
    # the form draws. The form's only: the settings answer's groups leave it out.
    previews: tuple[tuple[str, str], ...] = ()

    def as_json(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "label": self.label,
            "description": self.description,
            "keys": list(self.keys),
        }


@dataclass(frozen=True)
class Declaration:
    settings: list[Setting]
    groups: list[Group]


def _is_int(v: Any) -> bool:
    # bool is an int subclass in Python; "true" must not pass as 1.
    return isinstance(v, int) and not isinstance(v, bool)


def _bound(where: str, item: dict[str, Any], name: str) -> int | None:
    v = item.get(name)
    if v is not None and not _is_int(v):
        raise DeclarationError(f"{where}: {name} must be an integer")
    return v


def _build(module: str, item: dict[str, Any]) -> Setting:
    where = f"{module}.{item['key']}"
    kind = item["type"]
    items = item.get("items", "string")
    if kind != "list" and "items" in item:
        raise DeclarationError(f"{where}: items only applies to a list")
    if items not in ITEM_TYPES:
        raise DeclarationError(f"{where}: items must be one of {ITEM_TYPES}")
    numeric = kind == "integer" or (kind == "list" and items == "integer")
    text = kind == "string" or (kind == "list" and items == "string")
    lo, hi = _bound(where, item, "min"), _bound(where, item, "max")
    choices = tuple(str(c) for c in item.get("choices", ()))
    if (lo is not None or hi is not None) and not numeric:
        raise DeclarationError(f"{where}: min/max only apply to integer settings")
    if choices and not text:
        raise DeclarationError(f"{where}: choices only apply to string settings")
    if lo is not None and hi is not None and lo > hi:
        raise DeclarationError(f"{where}: min {lo} is above max {hi}")
    if not all(isinstance(item.get(k, ""), str) for k in ("short", "help", "example")):
        raise DeclarationError(f"{where}: short, help and example must be text")
    choices_from, form = item.get("choices_from", ""), item.get("format", "")
    if choices_from and choices_from not in CHOICE_LISTS:
        raise DeclarationError(f"{where}: choices_from must be one of {CHOICE_LISTS}")
    if form and form not in FORMATS:
        raise DeclarationError(f"{where}: format must be one of {FORMATS}")
    if choices_from and kind != "string":
        raise DeclarationError(f"{where}: choices_from only applies to string settings")
    listed_ids = form == "discord_id" and kind == "list" and items == "string"
    if form and kind != "string" and not listed_ids:
        raise DeclarationError(f"{where}: format only applies to string settings")
    if choices and choices_from:
        raise DeclarationError(f"{where}: either choices or choices_from, not both")
    strip = _strip(where, item.get("strip", []))
    words = item.get("words", [])
    if not isinstance(words, list) or not all(isinstance(w, str) and w for w in words):
        raise DeclarationError(f"{where}: words must be a list of words")
    setting = Setting(
        key=item["key"],
        type=kind,
        label=str(item.get("label") or item["key"].replace("_", " ").capitalize()),
        default=item.get("default"),
        choices=choices,
        min=lo,
        max=hi,
        items=items,
        short=item.get("short", ""),
        help=item.get("help", ""),
        example=item.get("example", ""),
        choices_from=choices_from,
        format=form,
        strip=strip,
        words=tuple(words),
    )
    if setting.default is not None:
        problem = check_values([setting], {setting.key: setting.default})
        if problem:
            raise DeclarationError(f"{where}: default invalid: {problem}")
    return setting


def _strip(where: str, raw: Any) -> tuple[tuple[str, bool], ...]:
    """A field's timing strip: a list of parts, each `text` and an optional `full` flag."""
    ok = isinstance(raw, list) and all(
        isinstance(p, dict) and isinstance(p.get("text"), str) and p["text"]
        and isinstance(p.get("full", False), bool)
        for p in raw
    )  # fmt: skip
    if not ok:
        raise DeclarationError(f"{where}: strip must be a list of parts with text")
    return tuple((p["text"], p.get("full", False)) for p in raw)


def _previews(where: str, raw: Any) -> tuple[tuple[str, str], ...]:
    """A group's previews: each a `caption` and a `look` the form can sketch."""
    ok = isinstance(raw, list) and all(
        isinstance(p, dict) and isinstance(p.get("caption"), str) and p.get("look") in PREVIEW_LOOKS
        for p in raw
    )  # fmt: skip
    if not ok:
        raise DeclarationError(f"{where}: previews need a caption and a look of {PREVIEW_LOOKS}")
    return tuple((p["caption"], p["look"]) for p in raw)


def _parse(module: str, raw: Any) -> list[Setting]:
    items = raw.get("settings") if isinstance(raw, dict) else None
    if not isinstance(items, list):
        raise DeclarationError(f"{module}: expected a 'settings' list")
    out: list[Setting] = []
    for item in items:
        if not isinstance(item, dict) or not KEY_RE.match(str(item.get("key", ""))):
            raise DeclarationError(f"{module}: bad setting {item!r}")
        if item.get("type") not in TYPES:
            raise DeclarationError(f"{module}.{item['key']}: type must be one of {TYPES}")
        out.append(_build(module, item))
    return out


def _groups(module: str, raw: Any, settings: list[Setting]) -> list[Group]:
    items = raw.get("groups", []) if isinstance(raw, dict) else None
    if not isinstance(items, list):
        raise DeclarationError(f"{module}: 'groups' must be a list")
    out: list[Group] = []
    for item in items:
        if not isinstance(item, dict) or not KEY_RE.match(str(item.get("id", ""))):
            raise DeclarationError(f"{module}: bad group {item!r}")
        where = f"{module} group {item['id']}"
        label, about, keys = item.get("label"), item.get("description", ""), item.get("keys")
        if not isinstance(label, str) or not label or not isinstance(about, str):
            raise DeclarationError(f"{where}: needs a label, and a description that is text")
        if not isinstance(keys, list) or not keys or not all(isinstance(k, str) for k in keys):
            raise DeclarationError(f"{where}: needs a list of keys")
        previews = _previews(where, item.get("previews", []))
        out.append(Group(item["id"], label, about, tuple(keys), previews))
    ids = [g.id for g in out]
    if len(set(ids)) != len(ids):
        raise DeclarationError(f"{module}: group ids must be unique")
    # The contract's rule: every declared key in exactly one group, so the form shows each once.
    grouped = [k for g in out for k in g.keys]
    declared = [s.key for s in settings]
    if sorted(grouped) != sorted(declared):
        missing = sorted(set(declared) - set(grouped))
        extra = sorted(set(grouped) - set(declared))
        twice = sorted({k for k in grouped if grouped.count(k) > 1})
        raise DeclarationError(
            f"{module}: every setting in exactly one group"
            f" (not grouped: {missing}, not declared: {extra}, twice: {twice})"
        )
    return out


def load_declarations(directory: Path) -> dict[str, Declaration]:
    result: dict[str, Declaration] = {}
    if not directory.is_dir():
        return result
    for path in sorted(directory.glob("*.yaml")):
        raw = yaml.safe_load(path.read_text())
        settings = _parse(path.stem, raw)
        result[path.stem] = Declaration(settings, _groups(path.stem, raw, settings))
    return result


def _check_one(s: Setting, value: Any) -> str | None:
    key = s.key
    if s.type == "list":
        if not isinstance(value, list):
            return f"{key} must be a list"
        for item in value:
            problem = _check_item(s, item)
            if problem:
                return problem
        return None
    return _check_item(s, value, scalar=True)


def _check_item(s: Setting, value: Any, scalar: bool = False) -> str | None:
    key = s.key
    kind = s.type if scalar else s.items
    if kind == "string":
        if not isinstance(value, str):
            return f"{key} must be a string" if scalar else f"{key} must list strings"
        if s.choices and value not in s.choices:
            return f"{key} must be one of {', '.join(s.choices)}"
        return _check_text(s, value)
    elif kind == "integer":
        if not _is_int(value):
            return f"{key} must be an integer" if scalar else f"{key} must list integers"
        if (s.min is not None and value < s.min) or (s.max is not None and value > s.max):
            lo = "" if s.min is None else f" from {s.min}"
            hi = "" if s.max is None else f" up to {s.max}"
            return f"{key} must be{lo}{hi}"
    elif kind == "number":
        if not isinstance(value, int | float) or isinstance(value, bool):
            return f"{key} must be a number"
    elif kind == "boolean" and not isinstance(value, bool):
        return f"{key} must be a boolean"
    return None


def _check_text(s: Setting, value: str) -> str | None:
    if s.choices_from == "timezones" and value not in zone_names():
        return f"{s.key} must be a time zone, such as UTC"
    if s.format == "color" and not COLOR_RE.fullmatch(value):
        return f"{s.key} must be a colour such as #ff8800"
    # Empty is no link at all, as an empty asset id is no asset.
    if s.format == "url" and value and not URL_RE.fullmatch(value):
        return f"{s.key} must be a link starting https:// or http://"
    if s.format == "discord_id" and not DISCORD_ID_RE.fullmatch(value):
        many = "must list Discord user ids" if s.type == "list" else "must be a Discord user id"
        return f"{s.key} {many} (17 to 20 digits)"
    return None


def check_values(declared: list[Setting], values: dict[str, Any]) -> str | None:
    """Return a problem description if a declared key has the wrong type or range, else None."""
    by_key = {s.key: s for s in declared}
    for key, value in values.items():
        setting = by_key.get(key)
        if setting is None:
            continue
        problem = _check_one(setting, value)
        if problem:
            return problem
    return None
