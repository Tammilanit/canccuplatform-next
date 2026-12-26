"""The words of a reminder before the doors open (#1602; contracts/bot.md, Alerts in Discord): what
is left, worst first, as admin's ready list says it, and when the doors open in the event's own
time zone. Serious things are in bold; past eight, the rest are counted."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from lanstage_kit.alert_message import SLOW

SHOWN = 8
WHEN = {
    "week": "Doors open in 7 days, {day} at {time}.",
    "day": "Doors open tomorrow, {day} at {time}.",
    "hours": "Doors open in 2 hours, at {time}.",
}


def _things(n: int) -> str:
    return f"{n} thing{'' if n == 1 else 's'}"


def _doors(data: dict[str, Any]) -> str:
    try:
        zone = ZoneInfo(str(data.get("time_zone") or "UTC"))
        at = datetime.fromisoformat(str(data["doors_at"])).astimezone(zone)
    except (KeyError, ValueError):
        return "The doors open soon."
    day = f"{at:%a} {at.day} {at:%b}"
    return WHEN.get(str(data.get("reminder")), WHEN["day"]).format(day=day, time=f"{at:%H:%M}")


def ready_embed(data: dict[str, Any]) -> dict[str, Any]:
    left = [i for i in data.get("left") or [] if isinstance(i, dict)]
    lines = [
        f"**{i.get('text', '')}**" if i.get("severity") == "serious" else str(i.get("text", ""))
        for i in left[:SHOWN]
    ]
    if len(left) > SHOWN:
        lines.append(f"…and {len(left) - SHOWN} more on the control center.")
    embed: dict[str, Any] = {
        "title": f"Before the doors open: {_things(len(left))} left",
        "description": _doors(data) + "\n\n" + "\n".join(lines),
        "color": SLOW,
    }
    ready, checked = data.get("ready"), data.get("checked")
    if isinstance(ready, int) and isinstance(checked, int):
        embed["footer"] = {"text": f"{ready} of {checked} ready"}
    return embed
