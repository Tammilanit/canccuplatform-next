"""The organiser shell for the Python modules' pages: the same markup as packages/ui's shell.ts
(docs/design/mockups.html, sheets 2, 3, 7 and 8), styled by packages/ui's ui.css, which each
module serves. Every function returns HTML text with every value escaped, but the parameters
that are HTML (`body`, `actions`, `description_html`), which the caller escapes. The modules
import every view from here: lanstage_kit.ui_views holds the front door, errors, empty states and
notices."""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from datetime import datetime
from typing import Any

from .access import modules_off
from .ui_base import (
    DASH,
    KIT_TEXTS,
    MENU,
    EventInfo,
    Viewer,
    bar_for,
    date_range,
    day_label,
    document,
    esc,
    event_clock,
    icon,
    local_time,
    logo,
    menu_for,
    sign_out_form,
    state_badge,
    tabs_nav,
    time_label,
)
from .ui_find import FIND_FIELD
from .ui_hub import hub_bar, hub_spec, hub_texts
from .ui_platform import platform_bar, platform_entry, platform_header, platform_menu
from .ui_tips import icon_button, info_tip, status_chip, tooltip
from .ui_views import empty_state, error_view, front_page, notice

# The modules import the shell from here; lanstage_kit.ui_base holds its data and small parts.
__all__ = [
    "DASH",
    "MENU",
    "EventInfo",
    "Viewer",
    "bar_for",
    "date_range",
    "day_label",
    "document",
    "empty_state",
    "error_view",
    "esc",
    "event_clock",
    "front_page",
    "hub_bar",
    "hub_spec",
    "hub_texts",
    "icon",
    "icon_button",
    "info_tip",
    "initials",
    "local_time",
    "menu_for",
    "modules_off",
    "notice",
    "shell_page",
    "sign_out_form",
    "state_badge",
    "status_chip",
    "time_label",
    "tooltip",
]


# Admin's script for the shell: it registers the service worker, which shows the offline page when
# a signed-in phone loses its connection (#440), and keeps the menu's Health note from admin's
# checks (#478); only a session's pages need it, as only they have a shell to keep.
# Beside it, the undo bar and the in-page question (#1603) and the menu's find field (#1605):
# packages/ui undo.js and find.js, served by admin.
SHELL_SCRIPT = (
    '<script src="/admin/static/shell.js" defer></script>'
    '<script src="/admin/static/undo.js" defer></script>'
    '<script src="/admin/static/find.js" defer></script>'
)


def initials(name: str) -> str:
    """The avatar's letters: the first of each of the first two words, `?` without any (as
    packages/ui's `initials`)."""
    return "".join(w[0].upper() for w in name.split()[:2]) or "?"


def _current(item_id: str, current: str | None) -> str:
    return ' aria-current="page"' if item_id == current else ""


def _menu(
    viewer: Viewer,
    current: str | None,
    event: EventInfo | None,
    notes: Mapping[str, tuple[str, str]],
) -> str:
    # On a phone the menu is More's sheet: what the bar already shows is left out of it.
    in_bar = {b["id"] for b in bar_for(viewer, _archived(event), _off(event))}

    def cls(base: str, bar: bool) -> str:
        return f"{base} {base}--bar" if bar else base

    groups = "".join(
        f'<div class="{cls("lanstage-menu__group", all(i["id"] in in_bar for i in g["items"]))}">'
        + (
            f'<p class="lanstage-overline lanstage-menu__label">{esc(g["label"])}</p>'
            if g["label"]
            else ""
        )
        + "".join(
            f'<a class="{cls("lanstage-menu__item", i["id"] in in_bar)}" href="{esc(i["href"])}"'
            f"{_current(i['id'], current)}>{icon(i['icon'])}{esc(i['label'])}"
            f"{_note(notes, i['id'])}</a>"
            for i in g["items"]
        )
        + "</div>"
        for g in menu_for(viewer, _off(event))
    )
    about = " · ".join(x for x in (date_range(event) if event else "", event and event.venue) if x)
    sheet = (
        '<div class="lanstage-menu__sheet"><p class="lanstage-menu__title">More</p>'
        '<button class="lanstage-button lanstage-button--ghost" type="button" '
        f'popovertarget="lanstage-menu" popovertargetaction="hide">{icon("close")}Close</button>'
        + (f'<p class="lanstage-menu__about">{esc(about)}</p>' if about else "")
        + "</div>"
    )
    return (
        f'<nav class="lanstage-menu" id="lanstage-menu" popover aria-label="Event">{sheet}'
        f"{FIND_FIELD}{groups}"
        f'<div class="lanstage-menu__foot">{_foot(viewer)}</div></nav>'
    )


def _foot(viewer: Viewer, *, account: bool = True) -> str:
    """The person and Sign out; the name leads to Your account (#1600), which the superadmin
    hostname does not serve, so the console's names no link."""
    mark = (
        f'<span class="lanstage-avatar" aria-hidden="true">{esc(initials(viewer.user_name))}</span>'
    )
    user = (
        f'<a class="lanstage-user" href="{MENU["account"]}">{mark}{esc(viewer.user_name)}</a>'
        if account
        else f'<div class="lanstage-user">{mark}{esc(viewer.user_name)}</div>'
    )
    return user + sign_out_form("Sign out", "lanstage-button lanstage-button--ghost")


def _note(notes: Mapping[str, tuple[str, str]], item_id: str) -> str:
    if item_id not in notes:
        return ""
    status, text = notes[item_id]
    return f'<span class="lanstage-badge lanstage-badge--{esc(status)}">{esc(text)}</span>'


def _tab(slot: dict[str, Any], current: str | None) -> str:
    label = esc(slot["label"])
    if slot["narrow"]:
        label = (
            f'<span class="lanstage-tabbar__wide">{label}</span>'
            f'<span class="lanstage-tabbar__narrow">{esc(slot["narrow"])}</span>'
        )
    if slot["id"] == "quick_add":
        cls, here = "lanstage-tabbar__item lanstage-tabbar__add", ""
    else:
        cls, here = "lanstage-tabbar__item", _current(slot["id"], current)
    return f'<a class="{cls}" href="{esc(slot["href"])}"{here}>{icon(slot["icon"])}{label}</a>'


def _archived(event: EventInfo | None) -> bool:
    return event is not None and event.status == "archived"


def _off(event: EventInfo | None) -> tuple[str, ...]:
    return event.off if event is not None else ()


def _tabbar(viewer: Viewer, current: str | None, event: EventInfo | None) -> str:
    links = [_tab(slot, current) for slot in bar_for(viewer, _archived(event), _off(event))]
    more = (
        '<button class="lanstage-tabbar__item" type="button" popovertarget="lanstage-menu">'
        f"{icon('more')}More</button>"
    )
    return f'<nav class="lanstage-tabbar" aria-label="Shortcuts">{"".join(links)}{more}</nav>'


def _header(
    event: EventInfo | None, now: datetime | None, entry: str = "", lang: str = "en"
) -> str:
    name = esc(event.name if event else None) or KIT_TEXTS.words(lang)("shell.event")
    if event and event.short_name:  # the short name where a phone has no room for the name
        name = (
            f'<span class="lanstage-hide-phone">{name}</span>'
            f'<span class="lanstage-show-phone">{esc(event.short_name)}</span>'
        )
    title = f'<span class="lanstage-header__title">{name}</span>'
    dates = date_range(event, lang) if event else ""
    meta = (
        '<span class="lanstage-header__sep"></span>'
        f'<span class="lanstage-header__meta">{esc(dates)}</span>'
        if dates
        else ""
    )
    badge = state_badge(event, now, lang) if event else ""
    clock = event_clock(event, now, lang) if event else ""
    end = f'<span class="lanstage-header__end">{clock}</span>'
    mark = logo(event, "lanstage-header__logo")
    return f'<header class="lanstage-header">{mark}{title}{meta}{badge}{entry}{end}</header>'


def shell_page(
    title: str,
    body: str,
    *,
    session: Viewer | None = None,
    event: EventInfo | None = None,
    current: str | None = None,
    css: Iterable[str] = (),
    description_html: str = "",
    crumb: tuple[str, str] | None = None,
    actions: str = "",
    tabs: Sequence[tuple[str, str, bool]] = (),
    narrow: bool = False,
    plain: bool = False,
    own_head: str = "",
    now: datetime | None = None,
    menu_notes: Mapping[str, tuple[str, str]] | None = None,
    platform: bool = False,
    platform_href: str | None = None,
    lang: str = "en",
    theme: bool = True,
) -> str:
    """An organiser page in the shell. `body`, `actions` and `description_html` are HTML; `tabs`
    are (href, label, current); `plain` leaves out the title row, for an error view that is its
    own title; `own_head` is a title row the page draws itself instead of the shell's, with no
    description under it (admin's homes, whose frames put their state there); `menu_notes`
    badge a menu item by id with (status, text) when its page needs a look; `platform` draws
    the superadmin console's shell (ui_platform.py) instead of an event's; `platform_href`, the
    console's address, gives a superadmin's session its place in an event's header. `lang` is
    the language of the page's words: organiser pages stay English (#1601), but a state of the
    sign-in page visitors meet is in theirs, and the header and banner follow it (#1655).
    `theme=False` on a hostname no event claims: no event tokens (document)."""
    if not plain and not own_head and not description_html.strip():
        # Every organiser and crew page says what it is for (#782, docs/design/README.md).
        raise ValueError(f"page description required: {title}")
    banner = ""
    if event and event.status == "archived":
        say = KIT_TEXTS.words(lang)
        ended = (
            say("banner.ended", event=esc(event.name))
            if event.name
            else say("banner.ended_unnamed")
        )
        banner = (
            f'<div class="lanstage-banner" role="status">{icon("archive")}<span>'
            f"<b>{say('banner.archived')}</b> {ended}</span></div>"
        )
    head = own_head
    if not plain and not own_head:
        back = (
            f'<a class="lanstage-crumb" href="{esc(crumb[0])}">{icon("left")}{esc(crumb[1])}</a>'
            if crumb
            else ""
        )
        desc = (
            f'<p class="lanstage-pagehead__desc">{description_html}</p>' if description_html else ""
        )
        end = f'<div class="lanstage-cluster">{actions}</div>' if actions else ""
        head = (
            f'<div class="lanstage-pagehead"><div>{back}<h1 class="lanstage-pagehead__title">'
            f"{esc(title)}</h1>{desc}</div>{end}</div>"
        )
    tab_nav = tabs_nav(title, tabs) if tabs else ""
    width = " lanstage-main--narrow" if narrow else ""
    main = (
        f'<div class="lanstage-content"><main class="lanstage-main{width}">'
        f"{head}{tab_nav}{body}</main></div>"
    )
    superadmin = bool(getattr(session, "superadmin", False))
    entry = platform_entry(platform_href) if superadmin and platform_href else ""
    top = (platform_header(now) if platform else _header(event, now, entry, lang)) + banner
    # An error page is nowhere in the menu, so nothing in it is marked (sheet 8).
    here = None if plain else current
    if session is None:
        shell = f'<div class="lanstage-shell lanstage-shell--bare">{top}{main}</div>'
    elif platform:
        nav, bar = platform_menu(here, _foot(session, account=False)), platform_bar(here)
        shell = f'<div class="lanstage-shell">{top}{nav}{main}{bar}</div>{SHELL_SCRIPT}'
    else:
        nav, bar = _menu(session, here, event, menu_notes or {}), _tabbar(session, here, event)
        shell = f'<div class="lanstage-shell">{top}{nav}{main}{bar}</div>{SHELL_SCRIPT}'
    look = getattr(session, "look", None)
    if platform:
        return document(title, shell, css=css, surface="platform", look=look)
    return document(title, shell, event=event, css=css, look=look, lang=lang, theme=theme)
