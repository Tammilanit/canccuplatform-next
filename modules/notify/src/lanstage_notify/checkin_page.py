"""The page a scanned check-in QR opens: `/notify/check-in?p=&c=` (Caddy strips `/notify`).

Server-rendered and phone-first (docs/design/mockups.html, sheet 7; #441); check-in.js only adds
what a server cannot know (the phone offline, the camera). Signing in goes straight to Discord
through admin's sign-in and comes back here by its return path (docs/plans/issue-188.md, Q2),
marked `signin=cancelled` when Discord said no. Checking in takes a tap, never a page load: a link
or an image elsewhere must not check anyone in. Checking in is optional (D11).
"""

from __future__ import annotations

import asyncio
from datetime import datetime
from typing import Any
from urllib.parse import urlencode

from lanstage_kit import KitError, ip_in_cidrs, parse_time, ui, venue_ip_check_active
from lanstage_kit.access import TenantContext
from lanstage_kit.rights import Session
from lanstage_kit.web_security import event_page_csp, new_nonce
from starlette.requests import Request
from starlette.responses import HTMLResponse, Response
from starlette.routing import Route

from . import app_views, language
from . import checkin_views as views
from .access import client_ip, session_of, tenant_ctx, tenant_of
from .checkin import (
    ROTATION_DEFAULT,
    CodeExpired,
    CodeInvalid,
    EventArchived,
    NotAMember,
    record,
    valid_code,
    valid_purpose,
)
from .deps import deps
from .hub_frame import hub_bar, viewer
from .language import clock, lang, say, speak
from .web import CSS, event_of

PATH = "/notify/check-in"  # as the browser sees it
PRIVACY = "/notify/privacy"


async def _page(
    request: Request,
    title: str,
    card: str,
    *,
    status: int = 200,
    menu: tuple[str | None, str, Session | None] | None = None,
) -> HTMLResponse:
    """One step of checking in: the event's poster above one card (sheet 7). The steps are one
    task each, without the hub's menu (L8); `menu` (its entry, the page's path and the session)
    gives it to a page past them: the done page and privacy."""
    event = await event_of(request)
    bar = ""
    if menu is not None:
        current, back, session = menu
        bar = hub_bar(request, current=current, back=back, session=session, event=event)
    doc = ui.front_page(
        title,
        card,
        event=event,
        css=CSS,
        centred=True,
        surface="hub",
        privacy=PRIVACY,
        bar=bar,
        lang=lang(),
    )
    response = HTMLResponse(doc, status_code=status)
    # "sign_in": never framed, so nobody can lay a look-alike over the check-in button.
    host = (request.url.hostname or "").lower()
    response.headers["content-security-policy"] = event_page_csp(new_nonce(), host, page="sign_in")
    # The code in the page is short-lived; a cached copy is useless and should not linger.
    response.headers["cache-control"] = "no-store"
    return response


def _back(purpose: str, code: str) -> str:
    return f"{PATH}?{urlencode({'p': purpose, 'c': code})}"


async def _invalid(request: Request, status: int = 400) -> HTMLResponse:
    title, text = say("checkin.invalid"), say("checkin.invalid_text")
    return await _page(request, title, views.card("alert", title, text), status=status)


async def error_page(request: Request, exc: KitError) -> HTMLResponse:
    """Every other refusal, also those of the kit's middleware (the tenants module or admin
    unreachable, a refused origin, a hostname that is no event's): a phone gets the page, never
    the API's JSON body."""
    # The browser's path, not request.url.path: Caddy has stripped `/notify`. A failed tap never
    # gets here with its code (submit says that itself), so a POST has only the bare page.
    retry = f"{PATH}?{request.url.query}" if request.url.query else PATH
    await speak(request, await viewer(request))
    return await _failed(request, retry, exc.status)


async def _failed(request: Request, retry: str, status: int) -> HTMLResponse:
    card = views.failed(retry)
    return await _page(request, say("checkin.failed"), card, status=status)


def _local_time(ctx: TenantContext, iso: str) -> str:
    at = parse_time(iso)
    return clock(at, ctx["time_zone"]) if at else ""


async def _closed_or_early(
    request: Request, ctx: TenantContext, now: datetime, status: int
) -> HTMLResponse | None:
    """Before the event, or after it, there is nothing to check in to: say when, or that it has
    closed. The rotating code already proves presence; this keeps an early scan from counting."""
    event = await event_of(request)
    ends = event.ends_at if event else None
    if ctx["status"] == "archived" or (ends and now >= parse_time(ends)):
        return await _page(request, say("checkin.closed"), views.closed(), status=status)
    starts = event.starts_at if event else None
    if starts and now < parse_time(starts):
        card = views.not_open(parse_time(starts), ctx["time_zone"])
        return await _page(request, say("checkin.not_open_title"), card, status=status)
    return None


async def _off_venue(
    request: Request, ctx: TenantContext, now: datetime, retry: str, status: int
) -> HTMLResponse | None:
    """An event with a venue checks in only from the venue's network, unless the venue's
    emergency switch is off (contracts/tenants.md, Venue IP check): the same rule as its screens."""
    venue = ctx["venue"]
    if not venue or not venue["addresses"] or not venue_ip_check_active(ctx, now):
        return None
    if ip_in_cidrs(client_ip(request), venue["addresses"]):
        return None
    hub = deps(request).hub
    wifi = await hub.venue_wifi(_host(request), request.headers.get("cookie")) if hub else []
    ssid = next((w.get("ssid") for w in wifi if w.get("visibility") == "public"), None)
    card = views.off_venue(ssid, retry)
    return await _page(request, say("checkin.off_venue"), card, status=status)


def _host(request: Request) -> str:
    return request.headers.get("host", "")


async def show(request: Request) -> Response:
    ctx = tenant_of(request)
    await speak(request, await viewer(request))
    purpose = valid_purpose(request.query_params.get("p"))
    code = valid_code(request.query_params.get("c"))
    if purpose is None or code is None:
        return await _invalid(request)
    back, now = _back(purpose, code), deps(request).now()
    gate = await _closed_or_early(request, ctx, now, 200) or await _off_venue(
        request, ctx, now, back, 200
    )
    if gate is not None:
        return gate
    session = await session_of(request)
    if session is None:
        cancelled = request.query_params.get("signin") == "cancelled"
        return await _page(request, say("checkin.title"), views.sign_in(back, cancelled))
    card = views.ready(session.user_name, purpose, code)
    return await _page(request, say("checkin.title"), card)


async def submit(request: Request) -> Response:
    tenant_of(request)
    await speak(request, await viewer(request))
    form = await request.form()
    purpose, code = valid_purpose(form.get("p")), valid_code(form.get("c"))
    if purpose is None or code is None:
        return await _invalid(request)
    back = _back(purpose, code)
    try:
        return await _check_in(request, purpose, code, back)
    except KitError as exc:
        if exc.status < 500:
            raise
        # Try again must come back to this code: the form's p and c are gone once this answers.
        return await _failed(request, back, exc.status)


async def _check_in(request: Request, purpose: str, code: str, back: str) -> Response:
    ctx = await tenant_ctx(request)
    d = deps(request)
    gate = await _closed_or_early(request, ctx, d.now(), 409) or await _off_venue(
        request, ctx, d.now(), back, 403
    )
    if gate is not None:
        return gate
    session = await session_of(request)
    if session is None:
        card = views.sign_in(back, False)
        return await _page(request, say("checkin.title"), card, status=401)
    try:
        found, created = await record(d, ctx, session, purpose, code)
    except CodeExpired:
        rotation = int(d.settings.get("check_in_rotation_seconds", ROTATION_DEFAULT))
        card = views.expired(rotation)
        return await _page(request, say("checkin.expired_title"), card, status=400)
    except CodeInvalid:
        return await _invalid(request)
    except EventArchived:
        return await _page(request, say("checkin.closed"), views.closed(), status=409)
    except NotAMember:
        # No link: the hub's join page (App track) does not exist yet.
        title = say("checkin.not_member")
        card = views.card("users", title, say("checkin.not_member_text"))
        return await _page(request, title, card, status=403)
    at = _local_time(ctx, found["checked_in_at"])
    cookie, zone = request.headers.get("cookie"), ctx["time_zone"]
    wifi: list[dict[str, Any]] = []
    now: dict[str, Any] | None = None
    if d.hub:
        # At once: each read may wait its whole timeout for a slow tenants or agenda.
        wifi, now = await asyncio.gather(
            d.hub.venue_wifi(_host(request), cookie), d.hub.agenda_now(_host(request), cookie)
        )
    if created:
        title = say("checkin.done")
        card = views.done(title, say("checkin.done_text", time=at), wifi, now, zone)
        return await _page(request, title, card, status=201, menu=(None, PATH, session))
    on = language.day(parse_time(found["checked_in_at"]) or d.now(), zone)
    if on == language.day(d.now(), zone):
        since = say("checkin.since_today", time=at)
    else:
        since = say("checkin.since", day=on, time=at)
    title = say("checkin.already")
    card = views.done(title, since, wifi, now, zone)
    return await _page(request, title, card, menu=(None, PATH, session))


# What the bot does with Discord (#893): each sentence as contracts/bot.md (Counts), tenants.md
# (the product owner's decision of 2026-11-29: no opt-out of the counts), 0034 (names are public,
# so no option hides one), notify.md (Discord DMs) and bot.md (Message content, scoped: #912)
# have it: privacy.discord_* in the catalogs.
DISCORD_PARTS = ("counts", "names", "messages", "photos")


def from_discord() -> str:
    parts = "".join(
        f"<p><b>{ui.esc(say(f'privacy.{k}'))}</b> {ui.esc(say(f'privacy.{k}_text'))}</p>"
        for k in DISCORD_PARTS
    )
    return f'<section class="lanstage-privacy__part"><h2>{ui.esc(say("privacy.discord"))}</h2>{parts}</section>'  # noqa: E501


async def privacy(request: Request) -> Response:
    """What signing in, checking in and the bot keep, until the App track's privacy centre
    (roadmap, step 11) offers export and delete; the facts are the contracts' (tenants.md, Privacy
    and retention; notify.md, Check-in; from_discord)."""
    tenant_of(request)
    session = await viewer(request)
    await speak(request, session)
    more = (
        f"<p>{ui.esc(say('privacy.checkin'))}</p>"
        f'<p class="lanstage-small lanstage-muted">{ui.esc(say("checkin.optional"))}</p>'
        f"{from_discord()}"
    )
    title = say("privacy.title")
    body = more + app_views.browser_data()
    card = views.card("lock", title, say("privacy.sign_in"), body, foot="")
    menu = ("privacy", PRIVACY, session)
    return await _page(request, title, card + app_views.PRIVACY_SCRIPT, menu=menu)


ROUTES = [
    Route("/check-in", show, methods=["GET"]),
    Route("/check-in", submit, methods=["POST"]),
    Route("/privacy", privacy, methods=["GET"]),
]
