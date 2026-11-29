"""The colour of an embed's bar by what it says (#876; D3, D4 and D8 of the step 6 book): one
table, so an announcement's level reads the same in its `/announce` preview and its post, and a
food order's state the same in every edit. None is the event's own colour (look.py). The levels are
Moments' (`info`, `important`, `urgent`), the screen's own. Discord draws no theme, so the values
are fixed: packages/ui's default tokens, amber the accent, red status-down, green status-ok, and a
grey that reads as off on Discord's dark and light grounds alike."""

from __future__ import annotations

from typing import Any

AMBER, RED, GREEN, GREY = 0xF59E0B, 0xEF4444, 0x22C55E, 0x64748B
LEVELS = {"important": AMBER, "urgent": RED}
"""Info, and a level this table does not know, keep the event's colour."""


def level(name: Any, event: int | None) -> int | None:
    return LEVELS.get(str(name), event)


def order(state: dict[str, Any], event: int | None) -> int | None:
    """A food order's bar: amber at Last call, green while it is here, grey once done."""
    step = state.get("state")
    if step == "open" and state.get("last_call"):
        return AMBER
    return {"arrived": GREEN, "done": GREY}.get(str(step), event)
