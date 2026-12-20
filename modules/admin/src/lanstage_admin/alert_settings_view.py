"""Health's Alert settings (plan-alert-settings): a 40 rem form, one compact row per kind (its
switch, its name, a sub-line and "after [- n +]"; on a phone "n min >"), Reminders on their own,
and the alert window's line at the foot. The save bar and its script are settings_form's.

"Where alerts go" (the channel, the role, the webhook) is the Discord delivery ticket's; the
venue-check kind waits for a screen event of refused pairings and the venues of the Go-public
track, so neither is here."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from lanstage_kit.ui import esc, icon

from .alert_settings import REMINDER_KEY, STORAGE_KEY
from .controls import stepper
from .declarations import Setting
from .forms import control_value

# (switch key, the plan's name, its sub-line, the number's key, its word, its unit)
KINDS = (
    ("alerts_screen_dark", "A screen is dark", "No word from it", "alerts_screen_dark_minutes"),
    (
        "alerts_screen_stuck",
        "A screen is stuck",
        "Online, drawing nothing",
        "alerts_screen_stuck_minutes",
    ),
    ("alerts_bot_offline", "The bot is offline", "", "alerts_bot_offline_minutes"),
    ("alerts_storage_nearly_full", "Storage nearly full", "Uploads still work", STORAGE_KEY),
)


def _was(s: Setting, saved: str, value: str) -> str:
    hidden = "" if value != saved else " hidden"
    words = ("on" if saved else "off") if s.type == "boolean" else saved
    return f'<p class="lanstage-field__hint" data-lanstage-was-hint{hidden}>Was {esc(words)}.</p>'


def _number(s: Setting, value: Any, stored: Any) -> str:
    """A whole number with its unit and Less and More, as settings.js steps and counts it; a phone
    shows it as "2 min >"."""
    fid = f"lanstage-field-{s.key}"
    unit = "%" if s.key == STORAGE_KEY else "min"
    shown, saved = control_value(s, value), control_value(s, stored)
    bounds = "".join(f" {k}={v}" for k, v in (("min", s.min), ("max", s.max)) if v is not None)
    control = (
        f'<span class="lanstage-inputgroup"><input class="lanstage-input" type=number step=1 '
        f'inputmode=numeric id={fid} name={s.key} value="{esc(shown)}"{bounds} required '
        f'data-lanstage-was="{esc(saved)}" aria-label="{esc(s.label)}">'
        f'<span class="lanstage-inputgroup__add">{unit}<span class="lanstage-only-phone"> &rsaquo;'
        "</span></span></span>"
    )
    return (
        f'<div class="lanstage-field lanstage-kind__after">{stepper(control, fid)}'
        f"{_was(s, saved, shown)}</div>"
    )


def _switch(s: Setting, value: Any, stored: Any, name: str, sub: str) -> str:
    fid = f"lanstage-field-{s.key}"
    shown, saved = control_value(s, value), control_value(s, stored)
    return (
        f'<div class="lanstage-field lanstage-kind__name"><input class="lanstage-switch" '
        f"type=checkbox role=switch id={fid} name={s.key}{' checked' if value else ''} "
        f'data-lanstage-was="{esc(saved)}"><label for={fid}>{esc(name)}'
        + (f'<span class="lanstage-kind__sub">{esc(sub)}</span>' if sub else "")
        + f"</label>{_was(s, saved, shown)}</div>"
    )


def alert_rows(
    declared: list[Setting], values: Mapping[str, Any], stored: Mapping[str, Any]
) -> str:
    by = {s.key: s for s in declared}
    rows = "".join(
        f'<div class="lanstage-kind">{_switch(by[on], values[on], stored[on], name, sub)}'
        f'<span class="lanstage-kind__word lanstage-hide-phone">'
        f"{'at' if key == STORAGE_KEY else 'after'}</span>"
        f"{_number(by[key], values[key], stored[key])}</div>"
        for on, name, sub, key in KINDS
    )
    remind = by[REMINDER_KEY]
    return (
        '<section class="lanstage-form-section"><h2 class="lanstage-card__title">What alerts</h2>'
        '<p class="lanstage-card__desc">Each problem, and when it alerts. Off still shows on '
        f'Health.</p><div class="lanstage-kinds">{rows}</div><p class="lanstage-muted '
        "lanstage-small\">The platform's parts alert the superadmins, not you; you see one word "
        "for them.</p></section>"
        '<section class="lanstage-form-section"><h2 class="lanstage-card__title">Reminders</h2>'
        '<div class="lanstage-kind"><span class="lanstage-kind__name"><label '
        f'for="lanstage-field-{REMINDER_KEY}">Remind every</label></span>'
        '<span class="lanstage-kind__word lanstage-hide-phone">until acked or back</span>'
        f"{_number(remind, values[REMINDER_KEY], stored[REMINDER_KEY])}</div></section>"
    )


def window_line(in_window: bool, status: str, quiet: bool) -> str:
    """The alert window's line (plan-alert-settings callout 1): the rule, and what it means now."""
    if in_window:
        now = "Now: the event is live, so alerts are sent."
    elif status != "live":
        now = (
            f"Now: the event is a {status or 'draft'}, so nothing is sent. Problems still show "
            "on Now."
        )
    else:
        # Live by its record but not yet in the engine's list of live events (read every 30 s).
        now = (
            "Now: quiet hours, so nothing is sent. Problems still show on Now."
            if quiet
            else "Now: the event just went live; alerts start within a minute."
        )
    return (
        f'<section class="lanstage-window" data-lanstage-live="window">{icon("clock")}<div>'
        '<p class="lanstage-window__title">Alerts are sent while the event is live, outside quiet '
        f"hours</p><p>{esc(now)}</p><p>Quiet hours come from the run of show.</p></div></section>"
    )
