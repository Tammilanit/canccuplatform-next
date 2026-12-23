"""The Event page's language and look (#748; the admin control room brief, sheet 07, D4).

The language is admin's own `language` setting: its section draws the settings form's control
(#732) and saves through admin's settings with their version, so a conflict keeps what was typed
(E3). The look is theming's: the section shows the event's logo by theming's one address and
leads to the Theme studio, where the logo and theme are chosen.

The time zone, admin's other "Time and language" setting, stays in Basics: it is the event
record's own value (#891), and the start and end typed beside it are read in it."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from lanstage_kit import KitError
from lanstage_kit.rights import Session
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


def look_section() -> str:
    return card(
        "look",
        "Look",
        f'<div class="lanstage-cluster"><img class="lanstage-header__logo" src="{LOGO_URL}" '
        'alt="The event&#x27;s logo"><p>The logo, colours and type of every page and screen, '
        "chosen in the Theme studio.</p></div>"
        f'<p><a class="lanstage-button lanstage-button--secondary" href="{STUDIO}">'
        "Open Theme studio →</a></p>",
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
