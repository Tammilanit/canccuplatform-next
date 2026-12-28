"""Privacy: `/notify/privacy` under More (#893, #1559; drawings priv-1280 and priv-390 of #1708,
docs/briefs/step-14-hardening/layout-priv-*.png). What signing in, checking in and the bot keep,
until the App track's privacy centre (roadmap, step 11) offers export and delete; the facts are
the contracts' (tenants.md, Privacy and retention; notify.md, Check-in; DISCORD_PARTS).

A title, one line and three cards, without the event's poster: the hub's menu names the event
(#1555). A PC sets the two halves of each card side by side (static/privacy.css); a phone keeps
the same order in one column."""

from __future__ import annotations

from lanstage_kit import ui
from lanstage_kit.ui import esc
from starlette.requests import Request
from starlette.responses import Response
from starlette.routing import Route

from . import app_views
from .access import tenant_of
from .hub_frame import hub_bar, more_word, respond, viewer
from .language import lang, say, speak
from .web import BASE, CSS, event_of

PATH = f"{BASE}/privacy"
STYLES = (*CSS, f"{BASE}/static/privacy.css")
# What the bot does with Discord (#893): each sentence as contracts/bot.md (Counts), tenants.md
# (the product owner's decision of 2026-11-29: no opt-out of the counts), 0034 (names are public,
# so no option hides one), notify.md (Discord DMs) and bot.md (Message content, scoped: #912)
# have it: privacy.<part> is its heading and privacy.<part>_text its words, in the catalogs.
DISCORD_PARTS = ("counts", "names", "messages", "photos")


def _part(heading: str, text: str, level: int = 2) -> str:
    return (
        f'<div class="lanstage-privacy__part"><h{level}>{esc(heading)}</h{level}>'
        f"<p>{esc(text)}</p></div>"
    )


def from_discord() -> str:
    parts = "".join(_part(say(f"privacy.{k}"), say(f"privacy.{k}_text"), 3) for k in DISCORD_PARTS)
    return (
        '<section class="lanstage-card lanstage-privacy__card" aria-labelledby="privacy-discord">'
        f'<h2 id="privacy-discord">{esc(say("privacy.discord"))}</h2>'
        f'<div class="lanstage-privacy__cols">{parts}</div></section>'
    )


def view() -> str:
    # Checking in is optional (D11): the last sentence of its paragraph, as the drawing has it.
    checking = f"{say('privacy.checkin')} {say('checkin.optional')}"
    kept = (
        '<section class="lanstage-card lanstage-privacy__card lanstage-privacy__card--pair">'
        f"{_part(say('privacy.sign_in_title'), say('privacy.sign_in'))}"
        f"{_part(say('privacy.checkin_title'), checking)}</section>"
    )
    # More is a sheet, not a page: the way back opens it, as the menu's own More does.
    back = (
        '<button class="lanstage-privacy__back" type="button" popovertarget="lanstage-hubmore">'
        f"{ui.icon('left')}{esc(more_word())}</button>"
    )
    return (
        f'<main class="lanstage-privacy">{back}'
        f'<h1 class="lanstage-privacy__title">{esc(say("privacy.title"))}</h1>'
        f'<p class="lanstage-privacy__lead">{esc(say("privacy.lead"))}</p>'
        f"{kept}{from_discord()}{app_views.browser_data()}{app_views.PRIVACY_SCRIPT}</main>"
    )


async def privacy(request: Request) -> Response:
    tenant_of(request)
    session = await viewer(request)
    await speak(request, session)
    event = await event_of(request)
    bar = hub_bar(request, current="privacy", back=PATH, session=session, event=event)
    title = say("privacy.title")
    doc = ui.document(title, bar + view(), event=event, css=STYLES, surface="hub", lang=lang())
    return respond(request, doc, 200, None)


ROUTES = [Route("/privacy", privacy, methods=["GET"])]
