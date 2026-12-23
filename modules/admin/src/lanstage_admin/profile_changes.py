"""What loading a profile replaces, part by part, in words (#748; the admin control room brief,
sheet 09 C, U8), so the question before a load names it before anything changes.

It follows what `Service._apply` does: each module the profile has settings for gets exactly the
profile's (a key it leaves out goes back to its default), admin's `timezone` goes to the event
record, the alert settings stay for someone without `admin.alerts.write` (alert_api.
guard_settings), and the event folder, with the look and the sounds, becomes the profile's."""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from .alert_settings import KEYS as ALERT_KEYS
from .declarations import Setting
from .event_zone import KEY as ZONE_KEY
from .event_zone import MODULE as ZONE_MODULE
from .module_parts import PARTS
from .zones import zone_label

# What a load never touches: the profile holds none of it (contracts/profile.md, What it does not
# hold), and admin applies no menus, kinds or topics from it today.
KEPT = (
    "People and their roles, the run of show, Food's menus and orders, notifications, who gets "
    "in, scores and photos, and the settings of parts the profile does not name."
)
# Said beside KEPT when theming has a published revision, which wins over the profile's theme
# and main logo (contracts/theming.md).
KEPT_PUBLISHED = (
    "And the look published in Theming, which wins over a profile's colours, fonts and logo."
)
SHOWN = 3
# A text value longer than this is named, not quoted: the row stays one line.
LONG = 24
# Units a number's label ends with, said after its new value instead.
UNITS = {"seconds", "minutes", "hours", "percent"}
UNIT = re.compile(r"^(.*) \((\w+)\)$")


@dataclass(frozen=True)
class Setup:
    """This event as a load finds it."""

    profile: Mapping[str, Any] | None  # the loaded record, None before any load
    settings: Mapping[str, Mapping[str, Any]]  # the stored values of each module
    zone: str  # the event record's time zone
    # Each role or name of the loaded record's `logos` and `sounds`, by its file's SHA-256 (None
    # when the file is missing): a load replaces the files, so the same path may be other bytes.
    logos: Mapping[str, str | None]
    sounds: Mapping[str, str | None]


def _plain(value: Any) -> str | None:
    """A value as the question says it; None for what doesn't fit in a line (lists, long text)."""
    if isinstance(value, bool):
        return "on" if value else "off"
    if isinstance(value, int | float):
        return f"{value:g}"
    if isinstance(value, str) and len(value) <= LONG:
        return value or "empty"
    return None


def _change(key: str, setting: Setting | None, old: Any, new: Any) -> str:
    """ "Screen offline after: 60 becomes 90 seconds"; only the label when a value isn't plain."""
    label = setting.label if setting else key.replace("_", " ").capitalize()
    before, after = _plain(old), _plain(new)
    if before is None or after is None:
        return label
    unit = UNIT.match(label)
    # The label's own unit ("(seconds)") goes once, after the new value.
    if unit and unit[2] in UNITS and not isinstance(old, bool | str):
        return f"{unit[1]}: {before} becomes {after} {unit[2]}"
    return f"{label}: {before} becomes {after}"


def _changes(
    keys: Sequence[str], declared: Sequence[Setting], old: Mapping[str, Any], new: Mapping[str, Any]
) -> str:
    """What each setting becomes, in the declarations' order; past three, how many more."""
    order = {s.key: (n, s) for n, s in enumerate(declared)}
    keyed = sorted(keys, key=lambda k: (order[k][0] if k in order else len(order), k))
    said = [_change(k, order[k][1] if k in order else None, old.get(k), new.get(k)) for k in keyed]
    more = len(said) - SHOWN
    if more > 0:
        return f"{'; '.join(said[:SHOWN])} and {more} more"
    return "; ".join(said)


def _settings_rows(
    document: Mapping[str, Any],
    now: Setup,
    declared: Mapping[str, Sequence[Setting]],
    may_alerts: bool,
) -> list[tuple[str, str]]:
    rows = []
    for module, values in (document.get("settings") or {}).items():
        old = dict(now.settings.get(module, {}))
        new = dict(values)
        if module == ZONE_MODULE:
            old.pop(ZONE_KEY, None)
            new.pop(ZONE_KEY, None)
            if not may_alerts:
                new = {k: v for k, v in new.items() if k not in ALERT_KEYS}
                new |= {k: old[k] for k in ALERT_KEYS if k in old}
        # A key not stored reads as its declared default, in the event and in the profile.
        default = {s.key: s.default for s in declared.get(module, ())}
        old = default | old
        new = default | new
        changed = [k for k in old.keys() | new.keys() if old.get(k) != new.get(k)]
        if changed:
            title = f"{PARTS[module].name if module in PARTS else module} settings"
            rows.append((title, _changes(changed, declared.get(module, ()), old, new)))
    return rows


def _shown(files: Mapping[str, str | None]) -> dict[str, str]:
    """The files that show: a role or name whose file is missing (None) shows nothing, as one
    that is not named."""
    return {k: v for k, v in files.items() if v is not None}


def _look(
    document: Mapping[str, Any],
    now: Setup,
    new_logos: Mapping[str, str | None],
    published: bool,
) -> list[str]:
    old = now.profile or {}
    parts = []
    if not published and (document.get("theme") or {}) != (old.get("theme") or {}):
        parts.append("Colours and fonts")
    # A published revision's logo wins over the profile's main one; other roles still change.
    ignored = {"main"} if published else set()
    new, today = _shown(new_logos), _shown(now.logos)
    if {k: v for k, v in new.items() if k not in ignored} != {
        k: v for k, v in today.items() if k not in ignored
    }:
        parts.append("logo" if parts else "Logo")
    return parts


def replaces(
    document: Mapping[str, Any],
    now: Setup,
    declared: Mapping[str, Sequence[Setting]],
    *,
    new_logos: Mapping[str, str | None] | None = None,
    new_sounds: Mapping[str, str | None] | None = None,
    may_alerts: bool = True,
    published: bool = False,
) -> list[tuple[str, str]]:
    """(part, what of it changes) for each part a load of `document` changes; [] when the load
    would leave this setup as it is. `new_logos` and `new_sounds` are the profile's files, as
    `Setup` holds them; `published`: theming has a published revision."""
    rows = []
    zone = (document.get("settings") or {}).get(ZONE_MODULE, {}).get(ZONE_KEY)
    if isinstance(zone, str) and zone != now.zone:
        rows.append(("Time zone", f"{zone_label(now.zone)} becomes {zone_label(zone)}"))
    rows += _settings_rows(document, now, declared, may_alerts)
    look = _look(document, now, new_logos or {}, published)
    if look:
        rows.append(("Look", ", ".join(look)))
    if _shown(new_sounds or {}) != _shown(now.sounds):
        rows.append(("Sounds", "The profile's sounds"))
    return rows
