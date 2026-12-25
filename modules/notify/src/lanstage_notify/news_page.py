"""The bell: `/notify/news` (Caddy strips `/notify`; #1558, U3 A, U6 A, D9 A, D20 A of the App
track's plan). Drawn for whoever the request names: the session, and this browser's subscription
by its token (`Authorization: Bearer`), which only the browser keeps (D20 A), so alerts.js reads
the page again with it and swaps the content in. Without either it is a guest's page: the public
news and the starting choices. What a guest sees follows the info-page mode and the event's
status, as the front door's (contracts/tenants.md, Info-page mode, Lifecycle)."""

from __future__ import annotations

import json
from typing import Any

from lanstage_kit import InfoPagesClosed, check_info_access, ui
from lanstage_kit.access import TenantContext
from lanstage_kit.rights import Session
from lanstage_kit.web_security import event_page_csp, new_nonce
from starlette.requests import Request
from starlette.responses import RedirectResponse, Response
from starlette.routing import Route

from . import alerts_views, delivery, inbox, people
from . import front_door_views as door
from . import news_views as views
from . import quiet as quiet_mod
from .access import client_ip, is_member, tenant_ctx, tenant_of
from .deps import Deps, deps
from .hub_frame import OFFLINE, Frame, hub_bar, viewer, with_offline_words
from .language import lang, say, speak
from .subscriptions import by_token, offered, switches
from .web import BASE, CSS, event_of

STYLES = (*CSS, f"{BASE}/static/alerts.css", f"{BASE}/static/news.css")


def _visible(request: Request, ctx: TenantContext, member: bool) -> bool:
    try:
        check_info_access(ctx, client_ip=client_ip(request), viewer="member" if member else "guest")
    except InfoPagesClosed:
        return False
    return True


async def _marks(conn: Any, ids: list[str], sub: Any, user: str | None) -> dict[str, str]:
    """Per notification, why this browser or person did not get it pushed (U6 A); deliveries of
    other browsers mark nothing."""
    rows = await conn.fetch(
        "SELECT notification_id, status FROM notify_deliveries"
        " WHERE notification_id = ANY($1::text[]) AND status IN ('held', 'capped', 'skipped')"
        " AND (subscription_id = $2 OR ($3::text IS NOT NULL AND recipient = 'user:' || $3))",
        ids,
        sub["id"] if sub is not None else None,
        user,
    )
    order = list(views.MARKS)
    out: dict[str, str] = {}
    for r in sorted(rows, key=lambda r: order.index(r["status"])):
        out.setdefault(r["notification_id"], say(f"news.mark.{r['status']}"))
    return out


async def seen(
    request: Request, d: Deps, ctx: TenantContext, session: Session | None, name: str
) -> views.Seen:
    member = session is not None and is_member(session.user_id)
    user = session.user_id if session is not None else None
    cap = await delivery.hourly_cap(d)
    async with d.db.tenant() as conn:
        sub = await by_token(conn, request)
        # Only somebody else signed in makes a person's token name nothing here: without a session
        # (it ended, 4 h idle) the token is still this browser's, pushes still reach it, and the
        # Manage API takes the token alone; unnamed, alerts.js would drop it.
        if sub is not None and user is not None and sub["user_id"] not in (None, user):
            sub = None
        found = await offered(d, conn)
        audiences = ["public", "attendees"] if member else ["public"]
        news = await inbox.fetch(conn, d.now(), None, audiences, user)
        marks = await _marks(conn, [r["id"] for r in news], sub, user)
        quiet = await quiet_mod.upcoming(conn, d.now())
        stored = sub["preferences"] if sub is not None else "{}"
        prefs = switches(json.loads(stored), found, user=user is not None)
        person = await people.one(conn, user) if member and user else None
        devices = (
            await conn.fetch(
                "SELECT id, device, created_at FROM notify_subscriptions WHERE user_id = $1"
                " ORDER BY created_at, id",
                user,
            )
            if user
            else []
        )

    def dm(topic: str, part: str, default: bool) -> bool:
        assert person is not None
        return person.wants(topic, part, "discord_dm", default)

    return views.Seen(
        news=news,
        marks=marks,
        groups=views.groups(found, prefs, dm if person is not None else None),
        zone=ctx["time_zone"],
        line=views.line(cap, quiet, ctx["time_zone"]),
        event_name=name,
        cap=cap,
        quiet=quiet is not None,
        subscription=sub["id"] if sub is not None else None,
        signed_in=session is not None,
        devices=list(devices),
        dm_fallback=person.dm_fallback if person is not None else None,
    )


async def _content(
    request: Request, ctx: TenantContext, session: Session | None, name: str
) -> tuple[str, Frame]:
    """The content, and its frame: the menu, or none on a page that tells the visitor the event
    is closed to them."""
    member = session is not None and is_member(session.user_id)
    if ctx["flags"].get("notify.enabled", True) is False:
        return views.off(), "menu"
    if ctx["status"] == "draft" and not member:
        return door.not_open(), "bare"
    if not _visible(request, ctx, member):
        return door.closed(ctx["info_page_mode"]), "closed"
    if ctx["status"] == "archived":
        return ui.notice("info", say("now.ended"), say("news.ended_text")), "menu"
    lead = door.draft_notice() if ctx["status"] == "draft" else ""
    return lead + views.page(await seen(request, deps(request), ctx, session, name)), "menu"


async def show(request: Request) -> Response:
    ctx = tenant_of(request)
    session = await viewer(request)
    await speak(request, session)
    event = await event_of(request)
    content, frame = await _content(request, ctx, session, (event.name if event else "") or "")
    menu = frame == "menu"
    bar = hub_bar(request, current="news", back=views.PATH, session=session, event=event)
    body = f'{bar if menu else ""}<main class="lanstage-news-page">{content}</main>'
    page = body + alerts_views.SCRIPT
    doc = ui.document(say("news.title"), page, event=event, css=STYLES, surface="hub", lang=lang())
    host = (request.url.hostname or "").lower()
    headers = {
        # The person's own news and this browser's switches: never in the HTTP cache or a shared
        # one. Only the worker keeps the page as its reader last saw it, to read offline, and
        # signing out deletes that copy (static/sw.js).
        "cache-control": "no-store",
        "vary": "cookie, authorization",
        "content-security-policy": event_page_csp(new_nonce(), host, page="sign_in"),
    }
    if frame != "bare":
        headers[OFFLINE] = "keep" if menu else "closed"
        doc = with_offline_words(doc)
    return Response(doc, media_type="text/html", headers=headers)


async def remove_device(request: Request) -> Response:
    """Remove one of the person's own devices (D9 A); anybody else's stays as it is."""
    await tenant_ctx(request)
    session = await viewer(request)
    if session is not None:
        async with deps(request).db.tenant() as conn:
            await conn.execute(
                "DELETE FROM notify_subscriptions WHERE id = $1 AND user_id = $2",
                request.path_params["id"],
                session.user_id,
            )
    return RedirectResponse(views.PATH, status_code=303)


ROUTES = [
    Route("/news", show, methods=["GET"]),
    Route("/news/devices/{id}/remove", remove_device, methods=["POST"]),
]
