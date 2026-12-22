"""An incident in Discord (#1303; contracts/admin.md, Alerts and incidents; contracts/bot.md, Alerts
in Discord): the one message the bot keeps per incident and the webhook fallback's copy of it say
the same words, so both build them here from the incident's view.

The view is what the `admin.alert.*` events said so far, folded by `merge`: the incident's words,
its state, since when, its ack, its mute and its recovery. Discord shows each time in the reader's
own clock (`<t:…>`), so no time zone is needed. Words only, never secrets or log lines (D3)."""

from __future__ import annotations

from datetime import datetime
from typing import Any

DOWN, SLOW, BACK, NEUTRAL = 0xD64545, 0xE0A030, 0x2E9E5B, 0x5865F2
STATES = {"down": "Down", "slow": "Slow", "keeps_changing": "Keeps changing"}
COMMON = ("id", "kind", "subject", "title", "audience")


def merge(view: dict[str, Any] | None, type_: str, data: dict[str, Any]) -> dict[str, Any]:
    """The view after one `admin.alert.*` event; unknown events change nothing."""
    out = dict(view or {})
    out.update({k: data[k] for k in COMMON if k in data})
    if data.get("state") and data["state"] != "joined":
        out["state"] = data["state"]
    if data.get("since"):
        out.setdefault("since", data["since"])
    what = type_.rsplit(".", 1)[-1]
    if what == "acked":
        out["acked"] = True
        out["acked_by"] = data.get("actor_user_id")
        out["ack_note"] = data.get("note")
    elif what == "muted":
        out["muted_until"] = data.get("until")
    elif what == "reminded" and data.get("mute_ended"):
        # A mute that ran out on its own sends no `muted` event, only this reminder.
        out["muted_until"] = None
    elif what == "recovered":
        out["closed"] = "recovered"
        out["down_seconds"] = data.get("down_seconds")
    elif what == "changed" and data.get("state") == "joined":
        out["closed"] = "joined"
    return out


def _at(iso: str | None, style: str = "t") -> str:
    if not iso:
        return ""
    return f"<t:{int(datetime.fromisoformat(iso).timestamp())}:{style}>"


def minutes(seconds: int | None) -> str:
    n = max(1, round((seconds or 0) / 60))
    return "1 min" if n == 1 else f"{n} min"


def is_open(view: dict[str, Any]) -> bool:
    return not view.get("closed")


def embed(view: dict[str, Any], acker: str | None = None) -> dict[str, Any]:
    """The incident as one embed: its title, what is true now, and since when. `acker` names who
    acked (`acked_by`) as the sender can: a Discord mention, which shows as the person's name and
    pings nobody under the senders' allowed mentions; without it, "Someone"."""
    state = str(view.get("state") or "down")
    since = view.get("since")
    fields: list[dict[str, Any]] = []
    if view.get("closed") == "recovered":
        lines = [f"Back after {minutes(view.get('down_seconds'))}. Nothing more to do."]
        if view.get("acked") and acker:
            lines.append(f"Acked by {acker}.")
        color = BACK
    elif view.get("closed") == "joined":
        lines = ["Now part of a larger incident: its message says the rest."]
        color = NEUTRAL
    else:
        word = STATES.get(state, "Down")
        lines = [f"{word} since {_at(since)} ({_at(since, 'R')})." if since else f"{word}."]
        color = SLOW if state == "slow" else DOWN
        if view.get("acked"):
            note = view.get("ack_note")
            lines.append(f"{acker or 'Someone'} is on it{f': “{note}”' if note else ''}.")
        else:
            lines.append("Not acked yet.")
        if view.get("muted_until"):
            lines.append(f"Muted until {_at(view['muted_until'])}.")
    if since:
        fields.append({"name": "Since", "value": _at(since), "inline": True})
    fields.append({"name": "State", "value": _state_field(view), "inline": True})
    return {
        "title": str(view.get("title") or "An incident")[:256],
        "description": "\n".join(lines),
        "color": color,
        "fields": fields,
    }


def _state_field(view: dict[str, Any]) -> str:
    if view.get("closed") == "recovered":
        return "Back"
    if view.get("closed") == "joined":
        return "Joined"
    word = STATES.get(str(view.get("state") or "down"), "Down")
    return f"{word}, {'acked' if view.get('acked') else 'not acked'}"


def reminder(data: dict[str, Any]) -> str:
    """A reminder's reply under its incident's message."""
    state = STATES.get(str(data.get("state") or "down"), "Down").lower()
    since = data.get("since")
    if data.get("mute_ended"):
        return f"The mute has ended and it is still {state}."
    after = f", since {_at(since)} ({_at(since, 'R')})" if since else ""
    return f"Reminder: still {state}{after}. Nobody has acked yet."


def digest(count: int) -> dict[str, Any]:
    """The one message that stands for the alerts past the cap (O3)."""
    said = "1 more alert" if count == 1 else f"{count} more alerts"
    return {
        "title": "More alerts than the channel should take",
        "description": f"{said} in the last 10 min. Open Health for each of them.",
        "color": NEUTRAL,
    }
