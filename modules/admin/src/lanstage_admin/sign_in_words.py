"""Which language the sign-in page visitors meet speaks (#1655; D15 A of
docs/briefs/step-14-hardening.md), with its texts in i18n/<language>.json beside this file.

The phone pages' rule, as far as it is known without signing in: the browser's own choice (the
kit's `lanstage_lang` cookie, which Notify's Language page sets), else the language of the event
whose hostname the page was reached on (admin's own `language` setting), else English. A
member's stored choice is Notify's, and only reachable signed in, so it is not read here. The
address names no language or event: only the cookie and the hostname choose, and the language is
always one of the kit's, so nothing from the request reaches the page as a language.

Organiser pages stay English (D14 B); the superadmin hostname's sign-in is the platform's and
stays English too."""

from __future__ import annotations

import logging
from pathlib import Path

from lanstage_kit import i18n
from lanstage_kit.tenant import tenant_scope
from starlette.requests import Request

from .db import Store
from .pages import event_context

log = logging.getLogger("lanstage.admin.sign_in")

TEXTS = i18n.Catalog.load(Path(__file__).resolve().parent / "i18n")
ENGLISH = TEXTS.words("en")
REFUSALS = frozenset(
    k.removeprefix("failed.") for k in TEXTS.texts["en"] if k.startswith("failed.")
) - {"title", "other"}
"""The error codes the sign-in page says in its own words; any other says `failed.other`."""


async def visitor_language(request: Request, store: Store | None) -> str:
    own = i18n.choice_of(request.cookies.get(i18n.COOKIE))
    if own is not None:
        return own
    context = await event_context(request)
    if context is None or store is None:
        return "en"
    try:
        with tenant_scope(context["tenant_id"]):
            _, values = await store.get_settings("admin")
    except Exception:  # the database down: the page still answers, in English
        log.warning("sign-in page: the event's language unread, English", exc_info=True)
        return "en"
    return i18n.language_of(values.get("language"))


def refusal(words: i18n.Words, code: str) -> str:
    """What went wrong, in the page's words: an operator's message never reaches a visitor."""
    return words(f"failed.{code}" if code in REFUSALS else "failed.other")
