"""Now, the hub's first page, at the event's base address `/`, which Caddy hands to notify
unchanged (#1557; L13 A, D21 A: it takes the place of the front door's poster, #750).

Each box is drawn from a read that exists (D1 A): the agenda's now and next, Moments' live
announcements, what the place's screens show (`GET /api/screen/now`), the pizza orders, the hot
game, the venue's Wi-Fi, each module's `me/summary` cards (D18 B) and Notify's own quiet hours. A
module that is off or does not answer leaves its box out (E2). The place is the zone the screen's
code names (`?zone=`, kept in the browser), else the event's first (D5 A). The answer carries an
ETag, so live.js reads again when the page is shown and once a minute for a 304 (D6 A).

What a guest sees follows the info-page mode; a draft shows guests nothing but that it is not open
(contracts/tenants.md, Info-page mode, Lifecycle): those states keep the old poster, without the
menu. For you and the Wi-Fi password go only to a member, by today's seam (access.is_member, P11).
"""

from __future__ import annotations

import asyncio
import hashlib
import re
from html import escape
from typing import Any

from lanstage_kit import InfoPagesClosed, KitError, check_info_access, ui
from lanstage_kit.access import TenantContext
from lanstage_kit.rights import Session
from lanstage_kit.web_security import event_page_csp, new_nonce
from starlette.requests import Request
from starlette.responses import HTMLResponse, Response
from starlette.routing import Route

from . import alerts_views, app_views, delivery, me_summary, news_views, quiet
from . import front_door_views as door
from . import now_views as views
from .access import client_ip, is_member, tenant_of
from .deps import deps
from .hub_frame import OFFLINE, SIGN_IN, hub_bar, respond, viewer, with_offline_words
from .language import lang, say, speak
from .subscriptions import offered
from .web import BASE, CSS, event_of

PRIVACY = "/notify/privacy"
STYLES = (*CSS, f"{BASE}/static/now.css", f"{BASE}/static/alerts.css")
SCRIPT = f'<script src="{BASE}/static/live.js" defer></script>'
ZONE_COOKIE = "lanstage_zone"
ZONE = re.compile(r"[a-z0-9_-]{2,32}")
"""The zone key's form (contracts/screen.md, Zones); anything else is no place."""
AGENDA_ZONE = re.compile(r"[a-z0-9_]{1,32}")
"""The zone keys the agenda takes (contracts/agenda.md); it answers others with a 400."""
KEEP_ZONE = 30 * 24 * 3600


def _poster(
    request: Request,
    title: str,
    card: str,
    event: ui.EventInfo | None,
    status: int,
    *,
    closed: bool = False,
) -> HTMLResponse:
    """The pages that keep the visitor out, under the event's poster as before (#750). `closed`:
    the info-page mode keeps them out; the worker keeps that for offline use (hub_frame.OFFLINE)."""
    doc = ui.front_page(
        title, card, event=event, css=CSS, surface="hub", privacy=PRIVACY, lang=lang()
    )
    response = HTMLResponse(with_offline_words(doc) if closed else doc, status_code=status)
    # As the check-in's: never framed, so nobody lays a look-alike over its way in.
    host = (request.url.hostname or "").lower()
    response.headers["content-security-policy"] = event_page_csp(new_nonce(), host, page="sign_in")
    response.headers["cache-control"] = "no-store"
    if closed:
        response.headers[OFFLINE] = "closed"
    return response


def _visible(request: Request, ctx: TenantContext, member: bool) -> bool:
    try:
        check_info_access(ctx, client_ip=client_ip(request), viewer="member" if member else "guest")
    except InfoPagesClosed:
        return False
    return True


def _place(request: Request) -> tuple[str | None, bool]:
    """The zone, and whether the code just named it (then the browser keeps it)."""
    asked = request.query_params.get("zone")
    if asked is not None and ZONE.fullmatch(asked):
        return asked, True
    kept = request.cookies.get(ZONE_COOKIE)
    return (kept if kept is not None and ZONE.fullmatch(kept) else None), False


async def _nothing() -> None:
    return None


async def _seen(
    request: Request, ctx: TenantContext, session: Session | None, member: bool, zone: str | None
) -> views.Seen:
    d = deps(request)
    hub, src = d.hub, d.now_sources
    host, cookie, ip = (
        request.headers.get("host", ""),
        request.headers.get("cookie"),
        client_ip(request),
    )

    def on(module: str) -> bool:
        return ctx["flags"].get(f"{module}.enabled", True) is not False

    # The screen first: it names the place, whose items the agenda then gives.
    screen = await src.screen_now(host, cookie, ip, zone) if src and on("screen") else None
    place = screen["zone"].get("key") if screen else zone
    # A Screen zone key may hold a hyphen, the agenda's not: such a place reads the whole event's
    # now and next rather than the agenda's 400 and no Now or Next at all.
    agenda_zone = place if isinstance(place, str) and AGENDA_ZONE.fullmatch(place) else None
    mine = member and session is not None and cookie is not None
    user = session.user_id if session is not None else ""

    def yours(module: str) -> bool:
        return mine and on(module)

    reads: list[Any] = await asyncio.gather(
        hub.agenda_now(host, cookie, ip, zone=agenda_zone) if hub and on("agenda") else _nothing(),
        hub.announcements(host, cookie, ip) if hub and on("moments") else _nothing(),
        hub.venue_wifi(host, cookie, ip) if hub else _nothing(),
        src.pizza_orders(host, cookie, ip) if src and on("pizza") else _nothing(),
        src.hot_game(ctx["tenant_id"]) if src and on("games") else _nothing(),
        src.summary("tournament", host, cookie or "", lang())
        if src and yours("tournament")
        else _nothing(),
        src.summary("pizza", host, cookie or "", lang()) if src and yours("pizza") else _nothing(),
        me_summary.cards(request, user) if yours("agenda") else _nothing(),
    )
    agenda, live, wifi, orders, surge, *cards = reads
    async with d.db.tenant() as conn:
        quiet_until = await quiet.until(conn, d.now())
    kind: views.Viewer = "member" if member else "guest" if session is None else "outsider"
    return views.Seen(
        zone=ctx["time_zone"],
        now=d.now(),
        viewer=kind,
        sign_in=f"{SIGN_IN}?next=%2F",
        agenda=agenda,
        live=live,
        orders=orders,
        surge=surge,
        screen=screen,
        wifi=wifi or [],
        cards=views.by_time([c for found in cards for c in found or []]) if mine else [],
        quiet_until=quiet_until,
    )


async def _alerts(request: Request, ctx: TenantContext, session: Session | None) -> tuple[str, str]:
    """The card that asks for alerts (U4 A, #1558), while Notifications is on at the event, and
    its question with the script, which go outside <main>."""
    if ctx["flags"].get("notify.enabled", True) is False:
        return "", ""
    d = deps(request)
    async with d.db.tenant() as conn:
        quiet_hours = await quiet.upcoming(conn, d.now())
        found = await offered(d, conn)
    event = await event_of(request)
    name = (event.name if event else "") or ""
    topics = news_views.words(news_views.groups(found, {}, None))
    box = alerts_views.box("now", event_name=name, signed_in=session is not None, topics=topics)
    cap = await delivery.hourly_cap(d)
    sheet = alerts_views.sheet(event_name=name, cap=cap, quiet=quiet_hours is not None)
    # The offer to get the app (U5 A, #1559) sits where the card does, and never beside it.
    return box + app_views.offer(name), sheet + alerts_views.SCRIPT + app_views.SCRIPT


async def show(request: Request) -> Response:
    ctx = tenant_of(request)
    session = await viewer(request)
    await speak(request, session)
    member = session is not None and is_member(session.user_id)
    event = await event_of(request)
    # Tenants names a draft only to its members; a guest's nameless poster would stand empty, so
    # the platform's stands in, as on a front door no event claims (#708).
    poster = event if event is not None and event.name else None
    crew = door.crew(session is not None)
    if ctx["status"] == "draft" and not member:
        return _poster(request, say("door.welcome"), door.not_open() + crew, poster, 200)
    if not _visible(request, ctx, member):
        card = door.closed(ctx["info_page_mode"]) + crew
        return _poster(request, say("door.welcome"), card, poster, 200, closed=True)
    zone, named = _place(request)
    lead = door.draft_notice() if ctx["status"] == "draft" else ""
    sheet = ""
    if ctx["status"] == "archived":
        content, states = views.ended(), {"organiser": say("now.state.organiser")}
    else:
        seen = await _seen(request, ctx, session, member, zone)
        ask, sheet = await _alerts(request, ctx, session)
        content, states = views.page(seen, ask), views.states(seen)
    bar = hub_bar(request, current="now", back="/", session=session, event=event, states=states)
    # The tag covers all the answer shows but the minute only time moves, so an unchanged read
    # is a 304; the page carries it too, so live.js's first read after a load can be one as well.
    drawn = views.unmoving(bar + lead + content)
    tag = 'W/"' + hashlib.sha256(drawn.encode()).hexdigest()[:32] + '"'
    main = f'<main class="lanstage-now" data-etag="{escape(tag)}">{lead}{content}</main>'
    page = f"{bar}{main}{sheet}{SCRIPT}"
    doc = ui.document(say("now.title"), page, event=event, css=STYLES, surface="hub", lang=lang())
    response = respond(request, doc, 200, tag, offline="keep")
    if named and zone is not None:
        response.set_cookie(
            ZONE_COOKIE, zone, max_age=KEEP_ZONE, path="/", samesite="lax", httponly=True
        )
    return response


async def error_page(request: Request, exc: KitError) -> HTMLResponse:
    """A hostname no event claims, or the tenants module not answering: still a page, never the
    API's JSON body."""
    await speak(request, None)
    if exc.status == 404:
        card = door.no_event() + door.crew(False)
        return _poster(request, say("door.no_event"), card, None, 404)
    return _poster(request, say("door.failed"), door.failed(), None, exc.status)


ROUTES = [Route("/", show, methods=["GET"])]
