"""What each part does and says, for Stack health's part cards (stack_views.py) and Health's
event rows (alert_views.py): its line, what its being down means, and a way on."""

from __future__ import annotations

from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from lanstage_kit.ui import esc, time_label

from .health import Check, Part
from .pages import BASE

# What a part's status means, in its chip's tooltip (#782).
HEALTH_TIPS = {
    "ok": "It answered the last check in time.",
    "degraded": "It answered the last check, but slowly or with a warning: see what it says.",
    "down": "It did not answer the last check. What to check says where to look.",
}
# A status beyond the three still gets words, never an empty bubble (#1343).
OTHER_TIP = "It answered the last check with a status this page does not know: see what it says."

# One line per part: what it does for the event.
DOES = {
    "admin": "Sign-in, settings, people",
    "agenda": "The run of show and its reminders",
    "notify": "Pushes and Discord posts",
    "screen": "Screens, zones and what they play",
    "screen-render": "Turns decks into slides",
    "theming": "The event's look",
    "tenants": "Events and their addresses",
    "games": "Games and surges",
    "tournament": "Matches and brackets",
    "bot": "The Discord bot and its servers",
    "pizza": "Food orders and their pizzerias",
    "moments": "Stories, cues and sound",
    "matches": "Runs, rounds and results",
}
# What a part that is down means for the event, so the crew knows how urgent it is.
MEANS = {
    "agenda": "Screens keep the run of show they have; changes wait until it is back.",
    "notify": "Messages wait and go out when it is back.",
    "screen": "Screens keep playing what they have; the Studio can't change them.",
    "screen-render": "New decks wait to be drawn; slides already drawn keep playing.",
    "theming": "Screens and pages keep the look they have.",
    "tenants": "Pages may not find their event, and signing in may fail.",
    "bot": "Discord commands and posts wait; screens and pages keep working.",
    "pizza": "Orders can't be made or changed; the screens keep the food they show.",
}
DEVICES = f"{BASE}/screen/devices"
# The bot's own state (its client, the server, the commands) is on the Discord page's Overview,
# beyond what Running can say, so its row leads there while it answers (P1 of the step 6 book).
DISCORD = "/bot/"


def _clock(check: Check, zone: str) -> str:
    # As the kit's time labels do: a zone this host doesn't know reads as UTC, not a 500.
    try:
        tz = ZoneInfo(zone)
    except (ZoneInfoNotFoundError, ValueError):
        tz = ZoneInfo("UTC")
    return check.at.astimezone(tz).strftime("%H:%M:%S")


def _link(href: str, label: str) -> str:
    return f'<a class="lanstage-row-way" href="{href}">{label} &rsaquo;</a>'


def says(part: Part, zone: str) -> tuple[str, str]:
    """(what the part says, its way on), as Health Now's "Open … &rsaquo;"; nothing while it
    runs, but Discord's way to its page."""
    if part.key == "bot" and part.status == "ok":
        return "", _link(DISCORD, "Open Discord")
    if part.status == "ok":
        return "", ""
    words = []
    if part.answer_ms is None:
        since = f" since {time_label(part.down_since, zone)}" if part.down_since else ""
        words.append(f"No answer{since}.")
    if part.detail:
        words.append(part.detail)
    if part.status == "down" and part.key in MEANS:
        words.append(MEANS[part.key])
    way = ""
    if part.key == "screen":
        way = _link(DEVICES, "Open devices")
    elif part.key == "bot" and part.status != "down":
        # /bot/ is the bot's own page: while the bot is down it is an error, so What to check.
        way = _link(DISCORD, "Open Discord")
    elif part.status == "down":
        way = (
            # Keyed by part, so health.js keeps it open across a check.
            f'<details class="lanstage-way" data-lanstage-part="{esc(part.key)}">'
            "<summary>What to check</summary>"
            "<p>Ask whoever runs the platform to look at "
            f"<code>{esc(part.key)}</code>: is it running, and what does its log say?</p>"
            "</details>"
        )
    return esc(" ".join(words)), way
