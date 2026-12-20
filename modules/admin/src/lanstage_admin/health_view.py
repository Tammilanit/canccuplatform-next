"""The Health page (docs/design/mockups.html, sheet 4): count tiles, then every part by name with
what it does, its status, what it says with a way on, its version, answer time and log name."""

from __future__ import annotations

from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from lanstage_kit.ui import esc, status_chip, time_label

from .health import EVERY_SECONDS, Check, Part
from .pages import BASE, HEALTH_ORDER, HEALTH_WORDS, part_name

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
# beyond what Running can say, so its row always leads there (P1 of the step 6 book).
DISCORD = "/bot/"


def _clock(check: Check, zone: str) -> str:
    # As the kit's time labels do: a zone this host doesn't know reads as UTC, not a 500.
    try:
        tz = ZoneInfo(zone)
    except (ZoneInfoNotFoundError, ValueError):
        tz = ZoneInfo("UTC")
    return check.at.astimezone(tz).strftime("%H:%M:%S")


def _says(part: Part, zone: str) -> str:
    """What the part says, with a way on; empty while it runs, but Discord's way to its page."""
    if part.key == "bot" and part.status == "ok":
        return f'<a class="lanstage-way" href="{DISCORD}">Open Discord</a>'
    if part.status == "ok":
        return ""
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
        way = f'<a class="lanstage-way" href="{DEVICES}">Open devices</a>'
    elif part.key == "bot" and part.status != "down":
        # /bot/ is the bot's own page: while the bot is down it is an error, so What to check.
        way = f'<a class="lanstage-way" href="{DISCORD}">Open Discord</a>'
    elif part.status == "down":
        way = (
            # Keyed by part, so health.js keeps it open across a check.
            f'<details class="lanstage-way" data-lanstage-part="{esc(part.key)}">'
            "<summary>What to check</summary>"
            "<p>Ask whoever runs the platform to look at "
            f"<code>{esc(part.key)}</code>: is it running, and what does its log say?</p>"
            "</details>"
        )
    return f"{esc(' '.join(words))}{' · ' if words and way else ''}{way}"


def _tiles(check: Check) -> str:
    counts = check.counts()
    tiles = [("", len(check.parts), "parts")] + [
        (f" lanstage-stat--{k}", counts[k], HEALTH_WORDS[k].lower())
        for k in ("ok", "degraded", "down")
    ]
    return (
        '<div class="lanstage-stats" data-lanstage-live="tiles">'
        + "".join(
            f'<div class="lanstage-card lanstage-stat{cls}"><p class="lanstage-stat__value">{n}</p>'
            f'<p class="lanstage-stat__label">{label}</p></div>'
            for cls, n, label in tiles
        )
        + "</div>"
    )


def health_body(check: Check, zone: str) -> tuple[str, str]:
    """(the page's description, its body), both HTML, for one check in the event's time zone."""
    description, body = _live(check, zone)
    # health.js swaps each data-lanstage-live part as the checks come in; the page's only script.
    return description, body + f'<script src="{BASE}/static/health.js" defer></script>'


def health_live(check: Check, zone: str) -> str:
    """Only the parts health.js swaps (each data-lanstage-live), as HTML: what it reads every 10 s,
    so it never reads the whole page with its menu and header."""
    return "".join(_live(check, zone))


def _live(check: Check, zone: str) -> tuple[str, str]:
    parts = sorted(check.parts, key=lambda p: (HEALTH_ORDER.get(p.status, 0), part_name(p.key)))
    says = {p.key: _says(p, zone) for p in parts}
    # "What it says" only when some part says something: an empty column is only noise.
    said = any(says.values())
    rows = "".join(
        f"<tr><td><b>{esc(part_name(p.key))}</b>"
        + (f'<span class="lanstage-table__sub">{esc(DOES[p.key])}</span>' if p.key in DOES else "")
        + "</td><td>"
        + status_chip(
            p.status, HEALTH_WORDS.get(p.status, p.status), HEALTH_TIPS.get(p.status, OTHER_TIP)
        )
        + "</td>"
        + (f"<td>{says[p.key]}</td>" if said else "")
        + f'<td class="lanstage-hide-phone lanstage-num">{esc(p.version)}</td>'
        f'<td class="lanstage-hide-phone lanstage-num">'
        f"{'no answer' if p.answer_ms is None else f'{p.answer_ms} ms'}</td>"
        f'<td class="lanstage-hide-phone"><code class="lanstage-muted">{esc(p.key)}</code></td>'
        "</tr>"
        for p in parts
    )
    table = (
        '<section class="lanstage-card lanstage-card--flush" data-lanstage-live="parts">'
        '<table class="lanstage-table">'
        f"<thead><tr><th>Part</th><th>Status</th>{'<th>What it says</th>' if said else ''}"
        '<th class="lanstage-hide-phone">Version</th><th class="lanstage-hide-phone">Answer</th>'
        '<th class="lanstage-hide-phone">Log name</th>'
        f"</tr></thead><tbody>{rows}</tbody></table></section>"
    )
    description = (
        f"Every part of the platform, checked every {EVERY_SECONDS} seconds. "
        f'<span data-lanstage-live="last-check">Last check {_clock(check, zone)}.</span>'
    )
    return description, _tiles(check) + table
