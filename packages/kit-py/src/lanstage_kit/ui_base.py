"""The organiser shell's data and small parts: the menu (its data in lanstage_kit.ui_menu), the
event, icons, times, the state badge, the sign-out form and the HTML document around a page.
lanstage_kit.ui draws the shell and lanstage_kit.ui_views the other views from them; lanstage_kit.ui
re-exports them for the modules."""

from __future__ import annotations

import html
from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any, Literal, Protocol
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from . import i18n
from .access import parse_time
from .rights import LOOKS
from .ui_menu import MENU as MENU


class Viewer(Protocol):
    """Who is signed in: the kit's Session."""

    @property
    def user_name(self) -> str: ...

    def has(self, right: str) -> bool: ...


@dataclass(frozen=True)
class EventInfo:
    """The event as `GET /api/tenants/current` describes it to anyone (contracts/tenants.md)."""

    name: str | None
    status: str
    time_zone: str = "UTC"
    starts_at: str | None = None
    ends_at: str | None = None
    venue: str | None = None
    short_name: str = ""
    """For narrow screens: the header on a phone (#782)."""
    description: str = ""
    """The poster text on the event's front door (#782)."""
    off: tuple[str, ...] = ()
    """The modules switched off for the event (`modules_off`): their pages leave the menu (#745)."""

    @classmethod
    def from_api(cls, body: Mapping[str, Any]) -> EventInfo:
        venue = body.get("venue")
        return cls(
            name=body.get("name"),
            status=str(body.get("status", "live")),
            time_zone=str(body.get("time_zone") or "UTC"),
            starts_at=body.get("starts_at"),
            ends_at=body.get("ends_at"),
            venue=venue.get("name") if isinstance(venue, Mapping) else None,
            short_name=str(body.get("short_name") or ""),
            description=str(body.get("description") or ""),
        )


def esc(value: Any) -> str:
    return html.escape("" if value is None else str(value), quote=True)


def _may(item: Mapping[str, Any], viewer: Viewer) -> bool:
    if item["rights"] == ["*"]:  # the crew desk (#744): whoever may open any other page
        others = (i for g in MENU["groups"] for i in g["items"] if i is not item)
        return any(_may(i, viewer) for i in others)
    return any(viewer.has(r) for r in item["rights"])


def menu_for(viewer: Viewer, off: Collection[str] = ()) -> list[dict[str, Any]]:
    """The menu's groups with only the pages this person may open, less the pages of the modules
    `off` names; empty groups are left out."""
    groups = [
        {
            "label": g["label"],
            "items": [i for i in g["items"] if _may(i, viewer) and i.get("module") not in off],
        }
        for g in MENU["groups"]
    ]
    return [g for g in groups if g["items"]]


def bar_for(
    viewer: Viewer, archived: bool = False, off: Collection[str] = ()
) -> list[dict[str, Any]]:
    """The bottom bar's slots this person may open, in order: id, label, href, icon and the
    label under 360 px; Quick add is `quick_add`. An archived event changes nothing, so its bar
    has no Quick add (sheets 2 and 8)."""
    pages = {i["id"]: i for g in menu_for(viewer, off) for i in g["items"]}
    slots = []
    for slot in MENU["bar"]:
        if slot["id"] == "quick_add" and archived:
            continue
        page = MENU["quick_add"] if slot["id"] == "quick_add" else pages.get(slot["id"])
        if page is None or not _may(page, viewer):
            continue
        label = slot.get("label") or page["label"]
        slots.append(
            {"id": slot["id"], "label": label, "href": page["href"], "icon": page["icon"]}
            | {"narrow": slot.get("narrow")}
        )
    return slots


def icon(name: str) -> str:
    return f'<span class="lanstage-i lanstage-i--{esc(name)}" aria-hidden="true"></span>'


# The page's language decides the format (UX audit B5, #1601): lanstage_kit.i18n holds them.
def local_time(value: str | datetime, time_zone: str) -> datetime:
    """`value` in the event's time zone; a zone this host doesn't know reads as UTC, not a 500."""
    try:
        zone = ZoneInfo(time_zone)
    except ZoneInfoNotFoundError, ValueError:
        zone = ZoneInfo("UTC")
    return (value if isinstance(value, datetime) else parse_time(value)).astimezone(zone)


def time_label(value: str | datetime, time_zone: str, lang: str = "en") -> str:
    """ "18:42" ("18.42" in Finnish), in the event's time zone."""
    return i18n.clock(local_time(value, time_zone), time_zone, lang)


def day_label(value: str | datetime, time_zone: str, lang: str = "en") -> str:
    """ "Sat 14 Mar" ("la 14.3." in Finnish), in the event's time zone."""
    return i18n.day(local_time(value, time_zone), time_zone, lang)


DASH = "\u2013"  # en dash, between the days of a range
KIT_TEXTS = i18n.Catalog.load(Path(__file__).resolve().parent / "i18n")
"""The kit's own words on visitors' pages (the poster's badge, the Privacy tag), #1601."""


def date_range(event: EventInfo, lang: str = "en") -> str:
    """The event's days: "Sat 14 \u2013 Sun 15 Mar" ("la 14.3. \u2013 su 15.3."), or ""."""
    if not event.starts_at:
        return ""
    if not event.ends_at:
        return day_label(event.starts_at, event.time_zone, lang)
    a, b = local_time(event.starts_at, event.time_zone), local_time(event.ends_at, event.time_zone)
    if lang == "fi":
        days = [i18n.day(a, event.time_zone, lang), i18n.day(b, event.time_zone, lang)]
        return days[0] if a.date() == b.date() else f" {DASH} ".join(days)
    if a.date() == b.date():
        return f"{a:%a} {a.day} {a:%b}"
    if (a.year, a.month) == (b.year, b.month):
        return f"{a:%a} {a.day} {DASH} {b:%a} {b.day} {b:%b}"
    return f"{a:%a} {a.day} {a:%b} {DASH} {b:%a} {b.day} {b:%b}"


def _upcoming(event: EventInfo, now: datetime) -> bool:
    return (
        event.status != "archived"
        and event.starts_at is not None
        and now < local_time(event.starts_at, event.time_zone)
    )


def event_clock(event: EventInfo, now: datetime | None = None, lang: str = "en") -> str:
    """The event clock, "18:42 UTC" ("18.42 UTC"), as the page was drawn; before the event
    starts there is none (the badge says when it starts)."""
    now = now or datetime.now().astimezone()
    if _upcoming(event, now):
        return ""
    local = local_time(now, event.time_zone)
    shown = i18n.clock(local, event.time_zone, lang)
    return (
        f'<time class="lanstage-clock" datetime="{esc(now.isoformat())}">{shown}'
        f"<small>{esc(local.tzname() or event.time_zone)}</small></time>"
    )


def state_badge(event: EventInfo, now: datetime | None = None, lang: str = "en") -> str:
    """Live, Starts <day>, Archived or Draft, as a badge."""
    now = now or datetime.now().astimezone()
    say = KIT_TEXTS.words(lang)
    if event.status == "archived":
        return f'<span class="lanstage-badge lanstage-badge--plain">{say("poster.archived")}</span>'
    if _upcoming(event, now) and event.starts_at:
        day = i18n.day(local_time(event.starts_at, event.time_zone), event.time_zone, lang)
        starts = esc(say("poster.starts", day=day.split(" ")[0]))
        return f'<span class="lanstage-badge lanstage-badge--primary">{starts}</span>'
    if event.status == "live":
        return f'<span class="lanstage-badge lanstage-badge--ok">{say("poster.live")}</span>'
    return f'<span class="lanstage-badge">{say("poster.draft")}</span>'


# Theming's one address for the event's logo, or its initials without one (contracts/theming.md,
# Reading the current theme), so a page shows it without reading the theme.
LOGO_URL = "/theming/logo"
# Tabs a phone shows until admin's shell.js fits as many as the row holds (#1671); the rest sit
# behind a count (sheet 2: no sideways scroll).
PHONE_TABS = 3


def logo(event: EventInfo | None, cls: str) -> str:
    return f'<img class="{cls}" src="{LOGO_URL}" alt="">' if event else ""


def tabs_nav(title: str, tabs: Sequence[tuple[str, str, bool]]) -> str:
    """A section's sub-pages. On a phone three show, the current one among them, and the rest
    open from "N more" (a popover, no script); a desktop shows them all in their order."""
    here = next((i for i, (_, _, current) in enumerate(tabs) if current), -1)
    shown = set(range(min(PHONE_TABS, len(tabs))))
    if len(tabs) > PHONE_TABS and here >= PHONE_TABS:
        shown = (shown - {PHONE_TABS - 1}) | {here}

    def link(href: str, label: str, current: bool, cls: str = "") -> str:
        attr = f' class="{cls}"' if cls else ""
        mark = ' aria-current="page"' if current else ""
        return f'<a{attr} href="{esc(href)}"{mark}>{esc(label)}</a>'

    links = "".join(
        link(h, label, c, "" if i in shown else "lanstage-tabs__extra")
        for i, (h, label, c) in enumerate(tabs)
    )
    rest = [t for i, t in enumerate(tabs) if i not in shown]
    more = (
        '<button class="lanstage-tabs__more" type="button" popovertarget="lanstage-tabs-more">'
        f'{len(rest)} more</button><div class="lanstage-tabs__menu" id="lanstage-tabs-more" '
        "popover>" + "".join(link(*t) for t in rest) + "</div>"
        if rest
        else ""
    )
    return f'<nav class="lanstage-tabs" aria-label="{esc(title)}">{links}{more}</nav>'


def sign_out_form(label: str, cls: str) -> str:
    return (
        f'<form method="post" action="{MENU["sign_out"]}"><button class="{cls}" type="submit">'
        f"{icon('out')}{esc(label)}</button></form>"
    )


MANIFEST = "/theming/manifest.webmanifest"


def document(
    title: str,
    body: str,
    *,
    event: EventInfo | None = None,
    css: Iterable[str] = (),
    surface: Literal["admin", "hub", "platform"] = "admin",
    look: str | None = None,
    lang: str = "en",
    theme: bool = True,
) -> str:
    """The HTML document around a shell or front page; `css` are the stylesheets, ui.css first,
    `lang` the language its words are in (organiser pages stay English, #1601).

    The event's look follows ui.css from theming's stable address (contracts/theming.md, The
    current tokens, for pages): organiser pages take the admin tokens, which fall back to the
    platform colours when the theme fails the contrast rules; the hub and check-in the theme's own.
    A hostname with no event answers 404 there: a page that knows its hostname has none passes
    `theme=False` and keeps ui.css's defaults without the request. The superadmin console has no
    event, so it links no theme and wears ui.css's platform colours."""
    full = f"{title} · {event.name}" if event and event.name else title
    # The person's look (#1600), on the root so ui.css and the event's tokens apply it before the
    # first paint; only the four known ones, never anything else into the attribute.
    # The visitors' pages keep the event's theme: no look on the hub's surface.
    root = f' data-lanstage-look="{look}"' if look in LOOKS and surface != "hub" else ""
    tokens = "admin-tokens.css" if surface == "admin" else "tokens.css"
    hrefs = list(css)
    if surface != "platform" and theme:
        hrefs[1:1] = [f"/theming/current/{tokens}"]
    links = "".join(f'<link rel="stylesheet" href="{esc(href)}">' for href in hrefs)
    if surface == "hub":
        # The event's app (contracts/theming.md, The phone hub): what a phone installs from here.
        links += f'<link rel="manifest" href="{MANIFEST}">'
    return (
        f'<!doctype html><html lang="{esc(lang)}"{root}><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        f"<title>{esc(full)}</title>{links}</head>"
        f'<body class="lanstage-page lanstage-surface lanstage-surface--{surface}">{body}</body>'
        "</html>"
    )
