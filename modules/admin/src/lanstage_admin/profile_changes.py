"""What loading a profile replaces, part by part, in words (#748; the admin control room brief,
sheet 09 C, U8), so the question before a load names it before anything changes.

It follows what `Service._apply` does: each module the profile has settings for gets exactly the
profile's (a key it leaves out goes back to its default), admin's `timezone` goes to the event
record, the alert settings stay for someone without `admin.alerts.write` (alert_api.
guard_settings), and the event folder, with the look and the sounds, becomes the profile's."""

from __future__ import annotations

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
SHOWN = 3


@dataclass(frozen=True)
class Setup:
    """This event as a load finds it."""

    profile: Mapping[str, Any] | None  # the loaded record, None before any load
    settings: Mapping[str, Mapping[str, Any]]  # the stored values of each module
    zone: str  # the event record's time zone
    logo: bytes | None  # the file the loaded record's `logos.main` names


def _labels(keys: Sequence[str], declared: Sequence[Setting]) -> str:
    """The settings' labels in the declarations' order; past three, how many more."""
    order = {s.key: (n, s.label) for n, s in enumerate(declared)}
    named = [order.get(k, (len(order), k.replace("_", " ").capitalize())) for k in keys]
    labels = [label for _, label in sorted(named)]
    more = len(labels) - SHOWN
    if more > 0:
        return f"{', '.join(labels[:SHOWN])} and {more} more"
    return ", ".join(labels)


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
        changed = [
            k
            for k in old.keys() | new.keys()
            if old.get(k, default.get(k)) != new.get(k, default.get(k))
        ]
        if changed:
            title = f"{PARTS[module].name if module in PARTS else module} settings"
            rows.append((title, _labels(changed, declared.get(module, ()))))
    return rows


def _look(document: Mapping[str, Any], now: Setup, new_logo: bytes | None) -> list[str]:
    old = now.profile or {}
    parts = []
    if (document.get("theme") or {}) != (old.get("theme") or {}):
        parts.append("Colours and fonts")
    if new_logo != now.logo:
        parts.append("logo" if parts else "Logo")
    return parts


def replaces(
    document: Mapping[str, Any],
    now: Setup,
    declared: Mapping[str, Sequence[Setting]],
    *,
    new_logo: bytes | None = None,
    may_alerts: bool = True,
) -> list[tuple[str, str]]:
    """(part, what of it changes) for each part a load of `document` changes; [] when the load
    would leave this setup as it is."""
    rows = []
    zone = (document.get("settings") or {}).get(ZONE_MODULE, {}).get(ZONE_KEY)
    if isinstance(zone, str) and zone != now.zone:
        rows.append(("Time zone", f"{zone_label(now.zone)} becomes {zone_label(zone)}"))
    rows += _settings_rows(document, now, declared, may_alerts)
    look = _look(document, now, new_logo)
    if look:
        rows.append(("Look", ", ".join(look)))
    if (document.get("sounds") or {}) != ((now.profile or {}).get("sounds") or {}):
        rows.append(("Sounds", "The profile's sounds"))
    return rows
