"""Language: `/notify/language` under More (#1601; D15 A, drawing lang-390). Follow the event,
Suomi or English: the person's own language for the event's pages. A guest's choice is kept in
the browser (the kit's `lanstage_lang` cookie, which every module's pages read); a member's also
with the person (`notify_people.language`), so their alerts come in it on any phone. "Follow the
event" forgets both. The screens keep the event's language."""

from __future__ import annotations

from lanstage_kit import KitError, i18n
from lanstage_kit import ui as kit_ui
from lanstage_kit.ui import esc
from starlette.requests import Request
from starlette.responses import RedirectResponse, Response
from starlette.routing import Route

from .access import is_member, tenant_ctx, writable
from .deps import deps
from .hub_frame import hub_bar, respond, viewer
from .language import event_language, lang, own_choice, say, speak
from .web import BASE, CSS, event_of

PATH = "/notify/language"
STYLES = (*CSS, f"{BASE}/static/language.css")
YEAR = 365 * 24 * 3600
NAMES = {"fi": "Suomi", "en": "English"}
"""Each language in its own words, as language pickers write them."""


def _option(value: str, name: str, hint: str, checked: bool) -> str:
    on = " checked" if checked else ""
    small = f'<small class="lanstage-language__hint">{esc(hint)}</small>' if hint else ""
    return (
        f'<label class="lanstage-language__option"><input type="radio" name="language"'
        f' value="{value}"{on}><span class="lanstage-language__name">{esc(name)}{small}</span>'
        "</label>"
    )


def view(event_name: str, event_lang: str, own: str | None, *, member: bool, saved: bool) -> str:
    named = say(f"language.name_{event_lang}")
    follow = say("language.follow_now", language=named, event=event_name or say("language.event"))
    options = _option("follow", say("language.follow"), follow, own is None) + "".join(
        _option(lang, NAMES[lang], "", own == lang) for lang in ("fi", "en")
    )
    note = say("language.note_member" if member else "language.note_guest")
    # Said in the language just chosen, which this page now speaks.
    done = kit_ui.notice("ok", say("language.saved")) if saved else ""
    return (
        f'<main class="lanstage-language"><h1 class="lanstage-language__title">'
        f"{esc(say('language.title'))}</h1>{done}"
        f'<form class="lanstage-language__form" method="post" action="{PATH}">'
        f'<fieldset class="lanstage-language__options"><legend class="lanstage-sr-only">'
        f"{esc(say('language.title'))}</legend>{options}</fieldset>"
        f'<p class="lanstage-language__note">{esc(note)}</p>'
        f'<button class="lanstage-button lanstage-button--primary" type="submit">'
        f"{esc(say('language.save'))}</button></form></main>"
    )


async def show(request: Request) -> Response:
    session = await viewer(request)
    await speak(request, session)
    event = await event_of(request)
    d = deps(request)
    own = await own_choice(request, session)
    member = session is not None and is_member(session.user_id)
    saved = request.query_params.get("saved") == "1"
    name = (event.name if event else "") or ""
    body = view(name, await event_language(d), own, member=member, saved=saved)
    bar = hub_bar(request, current="language", back=PATH, session=session, event=event)
    title = say("language.title")
    doc = kit_ui.document(title, bar + body, event=event, css=STYLES, surface="hub", lang=lang())
    return respond(request, doc, 200, None)


async def choose(request: Request) -> Response:
    form = await request.form()
    value = form.get("language")
    if value not in ("follow", *i18n.LANGUAGES):
        raise KitError("language: follow, en or fi", status=400, code="validation_failed")
    chosen = i18n.choice_of(value)
    session = await viewer(request)
    if session is not None:
        writable(await tenant_ctx(request))
        async with deps(request).db.tenant() as conn:
            await conn.execute(
                "INSERT INTO notify_people (user_id, language) VALUES ($1, $2)"
                " ON CONFLICT (tenant_id, user_id) DO UPDATE SET language = $2",
                session.user_id,
                chosen,
            )
    answer = RedirectResponse(f"{PATH}?saved=1", status_code=303)
    if chosen is None:
        answer.delete_cookie(i18n.COOKIE, path="/", samesite="lax")
    else:
        answer.set_cookie(i18n.COOKIE, chosen, max_age=YEAR, path="/", samesite="lax")
    return answer


ROUTES = [Route("/language", show, methods=["GET"]), Route("/language", choose, methods=["POST"])]
