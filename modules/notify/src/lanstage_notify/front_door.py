"""The event's front door: its base address `/`, which Caddy hands to notify unchanged (#750).

The sign-in front page's poster in the hub's look, and one card: the live announcements by level
(#780), what is on now and next, the public pages that are on, and a way in for the crew. Notify
serves it as the hub's module (App track), and the hub grows from here. What a guest sees follows
the info-page mode; a draft shows guests nothing but that it is not open (contracts/tenants.md,
Info-page mode, Lifecycle).
"""

from __future__ import annotations

import asyncio

from lanstage_kit import InfoPagesClosed, KitError, check_info_access, ui
from lanstage_kit.access import TenantContext
from lanstage_kit.rights import Session
from lanstage_kit.web_security import event_page_csp, new_nonce
from starlette.requests import Request
from starlette.responses import HTMLResponse, Response
from starlette.routing import Route

from . import alerts_views, delivery, news_views, quiet
from . import front_door_views as views
from .access import client_ip, is_member, tenant_of
from .deps import deps
from .hub_frame import hub_bar, viewer
from .subscriptions import offered
from .web import CSS, event_of

PRIVACY = "/notify/privacy"
STYLES = (*CSS, "/notify/static/alerts.css")


def _page(
    request: Request,
    title: str,
    card: str,
    event: ui.EventInfo | None,
    status: int,
    bar: str = "",
) -> HTMLResponse:
    doc = ui.front_page(
        title, card, event=event, css=STYLES, surface="hub", privacy=PRIVACY, bar=bar
    )
    response = HTMLResponse(doc, status_code=status)
    # As the check-in's: never framed, so nobody lays a look-alike over its way in.
    host = (request.url.hostname or "").lower()
    response.headers["content-security-policy"] = event_page_csp(new_nonce(), host, page="sign_in")
    # Now and next move, and a session changes the page: a cached copy would be stale or another's.
    response.headers["cache-control"] = "no-store"
    return response


def _visible(request: Request, ctx: TenantContext, member: bool) -> bool:
    try:
        check_info_access(ctx, client_ip=client_ip(request), viewer="member" if member else "guest")
    except InfoPagesClosed:
        return False
    return True


async def _card(request: Request, ctx: TenantContext, session: Session | None) -> tuple[str, bool]:
    """The card, and whether the event's pages are open to this visitor: a page that says they
    are not draws no menu either, as every entry in it would lead to the same refusal."""
    member = session is not None and is_member(session.user_id)
    if ctx["status"] == "draft" and not member:
        return views.not_open(), False
    if not _visible(request, ctx, member):
        return views.closed(ctx["info_page_mode"]), False
    parts = [views.draft_notice()] if ctx["status"] == "draft" else []
    if ctx["status"] == "archived":
        parts.append(views.ended())
    else:
        d = deps(request)
        now, live = None, None
        if d.hub:
            host, ip = request.headers.get("host", ""), client_ip(request)
            cookie = request.headers.get("cookie")
            now, live = await asyncio.gather(
                d.hub.agenda_now(host, cookie, ip), d.hub.announcements(host, cookie, ip)
            )
        # An urgent one is pinned above everything; the others lead "What's on" (#780, sheet 6).
        parts.insert(0, views.urgent(live or []))
        parts.append(await _alerts(request, ctx, session))
        parts += [
            views.whats_on(),
            views.announcements(live or [], d.now()),
            views.now_next(now, ctx["time_zone"], d.now()),
        ]
    parts.append(views.links(ctx["flags"]))
    return "".join(parts), True


async def _alerts(request: Request, ctx: TenantContext, session: Session | None) -> str:
    """The card that asks for alerts (U4 A, #1558), while Notifications is on at the event."""
    if ctx["flags"].get("notify.enabled", True) is False:
        return ""
    d = deps(request)
    async with d.db.tenant() as conn:
        quiet_hours = await quiet.upcoming(conn, d.now())
        found = await offered(d, conn)
    event = await event_of(request)
    card = alerts_views.card(
        "now",
        event_name=(event.name if event else "") or "",
        cap=await delivery.hourly_cap(d),
        quiet=quiet_hours is not None,
        signed_in=session is not None,
        topics=news_views.words(news_views.groups(found, {}, None)),
    )
    return card + alerts_views.SCRIPT


async def show(request: Request) -> Response:
    ctx = tenant_of(request)
    session = await viewer(request)
    card, open_ = await _card(request, ctx, session)
    card += views.crew(session is not None)
    event = await event_of(request)
    # Tenants names a draft only to its members; a guest's nameless poster would stand empty, so
    # the platform's stands in, as on a front door no event claims (#708).
    poster = event if event is not None and event.name else None
    bar = hub_bar(request, current="now", back="/", session=session, event=event) if open_ else ""
    return _page(request, "Welcome", card, poster, 200, bar)


async def error_page(request: Request, exc: KitError) -> HTMLResponse:
    """A hostname no event claims, or the tenants module not answering: still a page, never the
    API's JSON body."""
    if exc.status == 404:
        card = views.no_event() + views.crew(False)
        return _page(request, "No event here", card, None, 404)
    return _page(request, "Couldn't load the event", views.failed(), None, exc.status)


ROUTES = [Route("/", show, methods=["GET"])]
