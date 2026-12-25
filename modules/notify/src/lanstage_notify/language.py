"""Which language a visitor reads Notify's pages and alerts in (#1601; D15 A, drawing lang-390).

The event has a language (admin's `language` setting); each person may choose their own for the
attendee pages: a guest's choice is kept in the browser (the kit's `lanstage_lang` cookie, which
every module's pages read), a member's with the person too (`notify_people.language`), so their
alerts come in it on any phone. A member's stored choice comes first, then the browser's, then
the event's. Organiser pages stay English (the product owner, 2026-12-25).

The texts are in i18n/<language>.json beside this file. A page sets its language once, at its
start (`speak`); its views then `say` their texts, which read it from the request's context, as
the tenant is read: a view needs no language parameter, and with none set (the sender loop, a
test of one view) everything reads English."""

from __future__ import annotations

from contextvars import ContextVar
from datetime import datetime
from pathlib import Path
from typing import Any

from lanstage_kit import i18n
from lanstage_kit.rights import Session
from lanstage_kit.tenant import NoTenant
from starlette.requests import Request

from .deps import Deps, deps

TEXTS = i18n.Catalog.load(Path(__file__).resolve().parent / "i18n")
ENGLISH = TEXTS.words("en")
_now: ContextVar[i18n.Words | None] = ContextVar("lanstage_notify_words", default=None)


def _words() -> i18n.Words:
    return _now.get() or ENGLISH


def say(key: str, **values: Any) -> str:
    """One text in the current page's language."""
    return _words()(key, **values)


def lang() -> str:
    return _words().lang


def use(language: str) -> i18n.Words:
    """Speak `language` for the rest of this request (or task)."""
    words = TEXTS.words(language)
    _now.set(words)
    return words


def clock(value: datetime, time_zone: str) -> str:
    """ "20.30" in Finnish, "20:30" in English, in the event's time zone."""
    return i18n.clock(value, time_zone, lang())


def day(value: datetime, time_zone: str) -> str:
    """ "la 14.11." in Finnish, "Sat 14 Nov" in English."""
    return i18n.day(value, time_zone, lang())


async def event_language(d: Deps) -> str:
    """The event's language (admin's own `language`); English while admin does not answer."""
    if d.event_settings is None:
        return "en"
    try:
        await d.event_settings.ensure()
    except Exception:  # admin down: the page still answers, in English
        return "en"
    return i18n.language_of(d.event_settings.get("language", "en"))


async def stored_choice(d: Deps, user_id: str) -> str | None:
    async with d.db.tenant() as conn:
        value = await conn.fetchval(
            "SELECT language FROM notify_people WHERE user_id = $1", user_id
        )
    return i18n.choice_of(value)


def browser_choice(request: Request) -> str | None:
    return i18n.choice_of(request.cookies.get(i18n.COOKIE))


async def own_choice(request: Request, session: Session | None) -> str | None:
    """The person's own choice: a member's stored one, else this browser's; None: the event's."""
    if session is not None:
        try:
            stored = await stored_choice(deps(request), session.user_id)
        except NoTenant:  # an error page before the event is known: the browser's, or none
            stored = None
        if stored is not None:
            return stored
    return browser_choice(request)


async def speak(request: Request, session: Session | None) -> i18n.Words:
    """Set the page's language for this request: the person's own, else the event's."""
    event = await event_language(deps(request))
    return use(i18n.page_language(event, own=await own_choice(request, session)))
