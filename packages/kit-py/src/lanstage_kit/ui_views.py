"""The organiser pages' views beside the shell (docs/design/mockups.html, sheets 3 and 8): the
front door, the error page family, empty states and notices, in the same markup as packages/ui's
shell.ts. Every function returns HTML text with every value escaped; lanstage_kit.ui re-exports
them for the modules."""

from __future__ import annotations

from collections.abc import Iterable
from datetime import datetime
from typing import Literal

from .errors import KitError
from .ui_base import (
    KIT_TEXTS,
    EventInfo,
    Viewer,
    date_range,
    document,
    esc,
    icon,
    logo,
    menu_for,
    sign_out_form,
    state_badge,
)

# The product's name, on a front door no event claims (docs/decisions/0035).
PLATFORM_NAME = "LANstage"


def _event_poster(event: EventInfo, now: datetime | None, lang: str = "en") -> str:
    """The event's poster: its logo, name, dates, venue and poster text."""
    name = event.name or ""
    about = (
        f'<p class="lanstage-poster__about">{esc(event.description)}</p>'
        if event.description
        else ""
    )
    long = " lanstage-poster__name--long" if len(name) > 28 else ""
    venue = (
        f'<p class="lanstage-poster__venue">{icon("pin")}{esc(event.venue)}</p>'
        if event.venue
        else ""
    )
    return (
        f'<div class="lanstage-poster">{logo(event, "lanstage-poster__logo")}'
        f'<div class="lanstage-poster__name{long}">{esc(name)}</div>'
        f'<p class="lanstage-poster__meta">{esc(date_range(event, lang))}'
        f"{state_badge(event, now, lang)}</p>"
        f"{venue}{about}</div>"
    )


def _platform_poster(surface: Literal["admin", "hub"], platform: bool) -> str:
    """The platform's poster, where no event resolves (a dev server, a platform-level sign-in): an
    empty poster would leave half the page blank (#708), and the design keeps the poster column
    in every state (docs/design/README.md, decision 7). Theming has no logo without an event, so
    the mark is drawn. The organisers' line is the admin surface's only: the hub's are attendees'.
    The superadmin hostname's says what it is for instead (#1589).
    """
    line = ""
    if platform:
        line = '<p class="lanstage-poster__meta">Platform administration</p>'
    elif surface == "admin":
        line = '<p class="lanstage-poster__meta">Organisers and crew sign in here</p>'
    return (
        '<div class="lanstage-poster lanstage-poster--platform">'
        f'<span class="lanstage-poster__mark" aria-hidden="true">{PLATFORM_NAME[0]}</span>'
        f'<div class="lanstage-poster__name">{PLATFORM_NAME}</div>{line}</div>'
    )


def front_page(
    title: str,
    card: str,
    *,
    event: EventInfo | None = None,
    css: Iterable[str] = (),
    centred: bool = False,
    surface: Literal["admin", "hub"] = "admin",
    now: datetime | None = None,
    privacy: str | None = None,
    bar: str = "",
    poster: bool = True,
    lang: str = "en",
    platform: bool = False,
    theme: bool = True,
) -> str:
    """A front door (sign-in, check-in): the event's poster, or the platform's, beside or above
    one card (HTML). `privacy` is where the Privacy tag leads: the safety element of pages that
    take the event's look, which must be the page's last child (packages/ui README, the safety
    elements). `bar` is the hub's menu (lanstage_kit.ui_hub), drawn above the page (HTML); a page
    with it draws no tag, as Privacy is under its More. `poster=False` leaves the poster out, for
    a page whose menu already names the event: the card comes first. `platform` is the
    superadmin hostname's sign-in: the platform's poster with its own line, and on a phone the
    card right under it (ui.css). `lang`: the page's language. `theme=False`: a hostname no event
    claims, which links no event tokens (document)."""
    centre = " lanstage-front__card--center" if centred else ""
    front_card = f'<div class="lanstage-front__card{centre}">{card}</div>'
    tagged = bool(privacy) and not bar
    shown, cls = "", "lanstage-front lanstage-front--bare"
    if poster:
        shown = (
            _event_poster(event, now, lang)
            if event and not platform
            else _platform_poster(surface, platform)
        )
        cls = "lanstage-front lanstage-front--platform" if platform else "lanstage-front"
    if tagged:
        # The page keeps a free row at its foot, so the tag never covers the card.
        cls += " lanstage-front--privacy"
    word = KIT_TEXTS.words(lang)("front.privacy")
    tag = f'<a class="lanstage-privacy-link" href="{esc(privacy)}">{word}</a>' if tagged else ""
    body = f'{bar}<div class="{cls}">{shown}{front_card}</div>{tag}'
    return document(title, body, event=event, css=css, surface=surface, lang=lang, theme=theme)


_TITLES = {
    "no_access": "No access",
    "not_found": "Not found",
    "not_at_venue": "Venue network only",
    "archived": "Event archived",
    "failed": "Something went wrong",
    "refused": "Couldn't do that",
}


def _kind(exc: KitError) -> str:
    if exc.status >= 500:
        return "failed"
    if exc.code == "missing_right":
        return "no_access"
    if exc.code == "admin_access_restricted":
        return "not_at_venue"
    if exc.code == "event_archived":
        return "archived"
    if exc.status == 404:
        return "not_found"
    return "refused"


def _button(href: str, label: str, variant: str, ico: str = "") -> str:
    return (
        f'<a class="lanstage-button lanstage-button--{variant}" href="{esc(href)}">'
        f"{icon(ico) if ico else ''}{esc(label)}</a>"
    )


def error_view(
    exc: KitError,
    *,
    session: Viewer | None = None,
    page: str | None = None,
    event: str | None = None,
    retry: str | None = None,
    back: tuple[str, str] | None = None,
) -> tuple[str, str]:
    """An error page's (title, view): a title by case, one sentence in plain words, the next step
    and a way on. Right ids, paths and addresses stay in the server log (UX audit B3); only a
    refused change shows the module's own message."""
    kind = _kind(exc)
    may_open = [i for g in menu_for(session) for i in g["items"]] if session else []
    home = may_open[0] if may_open else None
    health = next((i for i in may_open if i["id"] == "health"), None)
    way_back = _button(back[0], back[1], "secondary") if back else ""
    # No retry after a form post (a link would GET it): the way back instead.
    again = _button(retry, "Try again", "primary", "refresh") if retry else way_back
    name = esc(event) if event else "this event"
    if kind == "no_access":
        go = _button(home["href"], f"Go to {home['label']}", "primary") if home else ""
        other = sign_out_form("Sign in as someone else", "lanstage-button lanstage-button--ghost")
        parts = (
            "lock",
            f"Your role in {name} doesn't include {esc(page or 'this page')}.",
            "If you need it, ask an event owner to add it to your role.",
            go + other,
        )
    elif kind == "not_found":
        go = _button(home["href"], f"Open {home['label']}", "primary") if home else ""
        text = (
            "There's nothing at this address. It may have been removed, or the link is cut short."
        )
        parts = ("compass", text, "", go or way_back)
    elif kind == "not_at_venue":
        # Only an organiser's choice refuses here (`admin_access: restricted`, #778): there may be
        # no venue Wi-Fi and the crew has no VPN, so the page names neither.
        parts = (
            "pin",
            "This event's organiser pages open only from the venue's network.",
            "Ask an organiser if you need in.",
            again,
        )
    elif kind == "archived":
        ended = esc(event) if event else "The event"
        text = f"{ended} has ended. Everything can still be read; nothing can be changed."
        parts = ("archive", text, "", way_back)
    elif kind == "failed":
        if health:
            next_step = "Try again in a moment. If it stays, Health shows which part is down."
            more = _button(health["href"], "Open Health", "secondary")
        else:
            next_step, more = "Try again in a moment. If it stays, tell an organiser.", ""
        parts = (
            "alert",
            "The page didn't load. It's on our side, not yours.",
            next_step,
            again + more,
        )
    else:
        parts = ("alert", esc(exc.message), "", way_back)
    ico, text, next_step, actions = parts
    nxt = f'<p class="lanstage-error__next">{next_step}</p>' if next_step else ""
    view = (
        f'<div class="lanstage-error"><span class="lanstage-error__icon">{icon(ico)}</span>'
        f'<h1 class="lanstage-error__title">{esc(_TITLES[kind])}</h1>'
        f'<p class="lanstage-error__text">{text}</p>{nxt}'
        f'<div class="lanstage-cluster">{actions}</div></div>'
    )
    return _TITLES[kind], view


def empty_state(ico: str, title: str, text: str, action: str = "") -> str:
    """What is missing, why it matters, the one next step (`action` is HTML)."""
    act = f'<div class="lanstage-cluster">{action}</div>' if action else ""
    return (
        f'<div class="lanstage-empty"><span class="lanstage-empty__icon">{icon(ico)}</span>'
        f'<p class="lanstage-empty__title">{esc(title)}</p>'
        f'<p class="lanstage-empty__text">{esc(text)}</p>{act}</div>'
    )


_NOTICE_ICONS = {"info": "info", "ok": "check-circle", "warn": "warn", "down": "alert"}


def notice(kind: str, title: str, text: str = "", actions: str = "") -> str:
    """A status colour, an icon, a title and a sentence (`actions` is HTML)."""
    role = "alert" if kind == "down" else "status"
    cls = "lanstage-notice" if kind == "info" else f"lanstage-notice lanstage-notice--{kind}"
    body = f"<p>{esc(text)}</p>" if text else ""
    act = f'<div class="lanstage-notice__actions">{actions}</div>' if actions else ""
    return (
        f'<div class="{cls}" role="{role}">{icon(_NOTICE_ICONS[kind])}'
        f'<div class="lanstage-notice__body"><p class="lanstage-notice__title">{esc(title)}</p>'
        f"{body}{act}</div></div>"
    )
