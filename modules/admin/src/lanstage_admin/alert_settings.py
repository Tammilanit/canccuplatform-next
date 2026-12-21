"""The event's alert settings (O7, sheet 05 as plan-alert-settings changes it): each event kind on
or off with its delay, the storage mark and the reminder interval, as admin settings in the
`alerts` group (declarations/admin.yaml). Quiet hours are no setting: they are the window's rule
(alert_window.py), and the page shows the window's line in their place."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from .alert_kinds import EVENT_KINDS
from .alert_rules import Timing

GROUP = "alerts"
REMINDER_KEY = "alerts_reminder_minutes"
STORAGE_KEY = "alerts_storage_percent"
# The kinds whose delay is a setting; storage alerts at its mark at once.
DELAYED = ("screen_dark", "screen_stuck", "bot_offline")
DEFAULTS: dict[str, Any] = {  # in the declarations' order (declarations/admin.yaml)
    "alerts_screen_dark": True,
    "alerts_screen_dark_minutes": 2,
    "alerts_screen_stuck": True,
    "alerts_screen_stuck_minutes": 1,
    "alerts_bot_offline": True,
    "alerts_bot_offline_minutes": 1,
    "alerts_storage_nearly_full": True,
    STORAGE_KEY: 90,
    REMINDER_KEY: 30,
}
KEYS = tuple(DEFAULTS)


def values_of(stored: Mapping[str, Any]) -> dict[str, Any]:
    """The group's values: what is stored, else the default."""
    return {k: stored.get(k, d) for k, d in DEFAULTS.items()}


def timing_of(stored: Mapping[str, Any]) -> Timing:
    values = values_of(stored)
    return Timing(
        reminder_s=int(values[REMINDER_KEY]) * 60,
        delays={k: int(values[f"alerts_{k}_minutes"]) * 60 for k in DELAYED},
        kinds_off=frozenset(k for k in EVENT_KINDS if not values[f"alerts_{k}"]),
    )


def storage_mark(stored: Mapping[str, Any]) -> int:
    return int(values_of(stored)[STORAGE_KEY])
