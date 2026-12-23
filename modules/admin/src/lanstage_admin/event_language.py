"""The Event page's language and look (#748; the admin control room brief, sheet 07, D4).

The language is admin's own `language` setting: its section draws the settings form's control
(#732) and saves through admin's settings with their version, so a conflict keeps what was typed
(E3). The look is theming's: the section shows the event's logo by theming's one address, the
current theme's name and main colours as theming answers them to the person (#1522), and leads to
the Theme studio, where the logo and theme are chosen.

The time zone, admin's other "Time and language" setting, stays in Basics: it is the event
record's own value (#891), and the start and end typed beside it are read in it."""

from __future__ import annotations

import re
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from typing import Any

from lanstage_kit import KitError
from lanstage_kit.rights import Session
from lanstage_kit.ui import esc, notice
from lanstage_kit.ui_base import LOGO_URL
from starlette.requests import Request
from starlette.responses import RedirectResponse, Response
from starlette.routing import Route

from .auth_routes import Need
from .declarations import Setting
from .event_widgets import EventData, Retry, card, words
from .event_widgets import status as _status
from .event_widgets import typed as _typed
from .forms import field_html, from_form, shown_words
from .pages import BASE
from .service import Service

KEY = "language"
STUDIO = "/theming/studio/"
NOT_SAVED = "Not saved"
CONFLICT = "Someone changed this meanwhile. What you typed is kept here: save again to use it."
Show = Callable[[Request, Session, Retry | None, int], Awaitable[Response]]


@dataclass(frozen=True)
class Language:
    """Admin's `language` as stored, with its settings version and declaration."""

    version: int
    value: Any
    setting: Setting


def language_section(session: Session, data: EventData, retry: Retry | None) -> str:
    now = data.language
    if now is None:
        return ""
    head = _status(data, KEY, retry)
    value = now.value if now.value is not None else now.setting.default
    if not session.has("admin.settings.write"):
        return card(KEY, "Language", head + words([("Language", shown_words(now.setting, value))]))
    typed = _typed(KEY, retry).get(KEY, value)
    form = (f"{BASE}/event/language", now.version, field_html(now.setting, typed))
    return card(KEY, "Language", head, form=form, version="settings_version")


# The look at a glance (sheet 07 A): the brand's two colours first, then the grounds, which on
# the card (itself drawn in the theme's surface) show little more than their edge.
MAIN_COLOURS = (
    ("primary", "Primary"),
    ("accent", "Accent"),
    ("surface", "Surface"),
    ("background", "Background"),
)
HEX = re.compile(r"#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?")


def _swatch(name: str, hex_: str) -> str:
    # An SVG fill, not a style attribute: the pages' CSP refuses inline styles.
    return (
        f'<li><svg class="lanstage-look__swatch" viewBox="0 0 1 1" aria-hidden="true">'
        f'<rect width="1" height="1" fill="{esc(hex_)}"/></svg>'
        f'<span class="lanstage-sr-only">{esc(name)} {esc(hex_)}</span></li>'
    )


def _theme_words(theme: Mapping[str, Any] | None) -> str:
    if theme is None:
        return notice("warn", "The theme didn't answer.", "The logo and the studio still work.")
    name = theme.get("name")
    if not (isinstance(name, str) and name):
        name = "the platform's default" if theme.get("revision") == 0 else "the event's own"
    tokens = theme.get("tokens")
    colours = tokens.get("colors", {}) if isinstance(tokens, Mapping) else {}
    colours = colours if isinstance(colours, Mapping) else {}
    swatches = "".join(
        _swatch(label, str(colours[key]))
        for key, label in MAIN_COLOURS
        if HEX.fullmatch(str(colours.get(key, "")))
    )
    return (
        f'<p class="lanstage-look__name">Theme: {esc(name)}</p>'
        f'<ul class="lanstage-look__swatches" aria-label="Its main colours">{swatches}</ul>'
    )


def look_section(data: EventData) -> str:
    return card(
        "look",
        "Look",
        '<div class="lanstage-look"><div class="lanstage-look__plate">'
        f'<img class="lanstage-look__logo" src="{LOGO_URL}" alt="The event&#x27;s logo"></div>'
        '<div class="lanstage-look__about"><p class="lanstage-look__title">Logo and theme</p>'
        f"{_theme_words(data.theme)}"
        f'<p><a class="lanstage-button lanstage-button--secondary" href="{STUDIO}">'
        "Open Theme studio →</a></p></div></div>",
    )


async def read_language(service: Service | None) -> Language | None:
    declared = {s.key: s for s in (service.declarations.get("admin", []) if service else [])}
    if service is None or KEY not in declared:
        return None
    version, values = await service.store.get_settings("admin")
    return Language(version, values.get(KEY), declared[KEY])


def language_routes(need: Need, service: Service | None, show: Show) -> list[Route]:
    async def save(request: Request) -> Response:
        session = await need(request, "admin.settings.write")
        now = await read_language(service)
        if service is None or now is None:
            raise KitError("no settings", status=503, code="settings_unavailable")
        form = await request.form()
        typed = {k: v for k, v in form.items() if isinstance(v, str)}
        try:
            version = int(typed.get("settings_version", ""))
            values = from_form([now.setting], form)
            await service.patch_settings("admin", version, values, session.user_id)
        except ValueError:
            retry = Retry(KEY, typed, NOT_SAVED, "Choose a language from the list.")
            return await show(request, session, retry, 400)
        except KitError as exc:
            if exc.code == "version_conflict":
                saved = shown_words(now.setting, now.value or now.setting.default)
                retry = Retry(KEY, typed, NOT_SAVED, f"{CONFLICT} Now: language {saved}.")
            elif exc.status == 400:
                retry = Retry(KEY, typed, NOT_SAVED, "Choose a language from the list.")
            else:
                raise
            return await show(request, session, retry, exc.status)
        return RedirectResponse(f"{BASE}/event?saved={KEY}#{KEY}", status_code=303)

    return [Route("/event/language", save, methods=["POST"])]
