"""The Settings page's list (docs/design/mockups.html, sheet 2): each part's settings with a short
summary, their current values at a glance and when they last changed, and the last changes beside
them where the window is wide enough."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime
from typing import Any

from lanstage_kit.ui import day_label, empty_state, esc, icon, time_label

from .db import SettingsChange
from .declarations import Setting
from .forms import _words, label_parts

# Per part: what its settings are about, in a few words, and its values at a glance. A glance
# names settings by key; a part not listed here shows its first labels and a count instead.
GROUPS: dict[str, tuple[str, str]] = {
    "admin": ("Time zone, language", "{timezone} · {language}"),
    "agenda": ("Reminders, notification channels", "Reminders {reminder_leads_minutes} min before"),
    "games": ("Surges", "Surges {surges} · {surge_threshold} players"),
    "notify": ("Topics, push limits, check-in codes", "{hourly_cap} pushes an hour"),
    "screen": (
        "When a screen shows as offline, web pages, the ticker",
        "Offline after {offline_after_seconds} s",
    ),
}
SHOWN_CHANGES = 6


def _value(value: Any) -> str:
    if isinstance(value, bool):
        return "on" if value else "off"
    if isinstance(value, list):
        return ", ".join(_value(v) for v in value) or "none"
    return _words(value) if isinstance(value, str) and value.islower() else str(value)


def _current(declared: list[Setting], values: Mapping[str, Any]) -> dict[str, str]:
    return {s.key: _value(values.get(s.key, s.default)) for s in declared}


def glance(module: str, declared: list[Setting], values: Mapping[str, Any]) -> tuple[str, str]:
    """The row's sub-line and its values at a glance."""
    if module in GROUPS:
        about, shape = GROUPS[module]
        return about, shape.format_map(_current(declared, values))
    labels = [label_parts(s)[0] for s in declared[:3]]
    count = f"{len(declared)} {'setting' if len(declared) == 1 else 'settings'}"
    return ", ".join(labels), count


def when(at: datetime | None, now: datetime, time_zone: str) -> str:
    """ "today 09:12", "Fri 13 Mar" or "never changed", in the event's time zone."""
    if at is None:
        return "never changed"
    if day_label(at, time_zone) == day_label(now, time_zone):
        return f"today {time_label(at, time_zone)}"
    return day_label(at, time_zone)


# A history line is short, so a unit reads as sheet 2 writes it: "45 s", not "45 seconds".
_SHORT_UNITS = {"seconds": "s", "minutes": "min"}
_KEY_UNITS = {"_seconds": "seconds", "_minutes": "minutes"}


def _label_of(key: str, declared: list[Setting]) -> tuple[str, str]:
    """The setting's label and unit as the form shows them, or for an undeclared key (a profile
    can carry any) its words: `rotation_seconds` reads "Rotation", in seconds."""
    if setting := next((s for s in declared if s.key == key), None):
        return label_parts(setting)
    for suffix, unit in _KEY_UNITS.items():
        if key.endswith(suffix) and key != suffix[1:]:
            return _words(key.removesuffix(suffix)), unit
    return _words(key), ""


def _numbers(value: Any) -> bool:
    items = value if isinstance(value, list) else [value]
    return all(isinstance(v, int | float) and not isinstance(v, bool) for v in items)


def _line(change: SettingsChange, key: str, group: str, declared: list[Setting]) -> str:
    label, unit = _label_of(key, declared)
    value = change.changes[key]
    # A unit follows a number ("45 s"). Any other value, whatever the key or the declaration
    # says it holds, leaves the unit in the label: "Rotation (seconds) to Auto".
    if unit and value is not None and not _numbers(value):
        label, unit = f"{label} ({unit})", ""
    unit = f" {_SHORT_UNITS.get(unit, unit)}" if unit else ""
    where = f"{esc(group)} → {esc(label)}"
    # A picture's value is an asset id, which says nothing to a person (#1707).
    if any(s.key == key and s.format == "picture" for s in declared):
        return f"chose a picture for {where}" if value else f"removed the picture of {where}"
    if isinstance(value, bool):
        return f"turned {'on' if value else 'off'} {where}"
    if value is None:
        return f"cleared {where}"
    return f"set {where} to {esc(_value(value))}{esc(unit)}"


def last_changes(
    changes: list[SettingsChange],
    names: Mapping[str, str],
    groups: Mapping[str, str],
    declarations: Mapping[str, list[Setting]],
    now: datetime,
    time_zone: str,
) -> str:
    """The side panel: the newest changes across every part, one line per setting."""
    lines = [(change, key) for change in changes for key in sorted(change.changes)][:SHOWN_CHANGES]
    items = "".join(
        f'<li><span class="lanstage-muted lanstage-num">{esc(when(c.changed_at, now, time_zone))}'
        f"</span><span><b>{esc(names.get(c.actor_user_id or '', 'Someone'))}</b> "
        f"{_line(c, key, groups.get(c.module, c.module), declarations.get(c.module, []))}"
        "</span></li>"
        for c, key in lines
    )
    body = (
        f'<ul class="lanstage-history">{items}</ul>'
        if items
        else '<p class="lanstage-muted lanstage-small">Nothing has been changed yet.</p>'
    )
    return (
        '<section class="lanstage-card lanstage-split__side"><h2 class="lanstage-card__title">'
        'Last changes</h2><p class="lanstage-card__desc">Across every group, newest first.</p>'
        f"{body}</section>"
    )


def settings_list(rows: list[tuple[str, str, str, str, str, str]]) -> str:
    """The list: (href, icon, title, about, glance, when) per part."""
    if not rows:
        return empty_state("sliders", "Nothing to set yet", "No module declares settings.")
    items = "".join(
        f'<a class="lanstage-list__row" href="{esc(href)}">'
        f'<span class="lanstage-list__icon">{icon(ico)}</span>'
        f'<span class="lanstage-list__main"><p class="lanstage-list__title">{esc(title)}</p>'
        f'<p class="lanstage-list__meta">{esc(about)}</p></span>'
        f'<span class="lanstage-list__end"><span class="lanstage-list__glance">{esc(values)}'
        f'<span class="lanstage-hide-phone">{esc(changed)}</span></span>{icon("right")}</span></a>'
        for href, ico, title, about, values, changed in rows
    )
    return (
        f'<section class="lanstage-card lanstage-card--flush"><div class="lanstage-list">{items}'
        "</div>"
        "</section>"
    )
