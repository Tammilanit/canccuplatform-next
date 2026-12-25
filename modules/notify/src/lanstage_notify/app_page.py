"""Add a shortcut: `/notify/app` (Caddy strips `/notify`; #1559, U5 A and E3 A of the App track's
plan), under More, and where an iPhone that asks for alerts is sent first (`?for=alerts`). It
shows nobody's data, only the event's name, and follows the info-page mode and the event's
status as the bell page does."""

from __future__ import annotations

from lanstage_kit import InfoPagesClosed, check_info_access
from lanstage_kit import ui as kit_ui
from lanstage_kit.web_security import event_page_csp, new_nonce
from starlette.requests import Request
from starlette.responses import Response
from starlette.routing import Route

from . import app_views as views
from . import front_door_views as door
from . import news_views
from .access import client_ip, is_member, tenant_of
from .hub_frame import hub_bar, viewer
from .language import lang, speak
from .web import BASE, CSS, event_of

STYLES = (*CSS, f"{BASE}/static/alerts.css", f"{BASE}/static/app.css")


async def show(request: Request) -> Response:
    ctx = tenant_of(request)
    session = await viewer(request)
    await speak(request, session)
    event = await event_of(request)
    name = (event.name if event else "") or ""
    member = session is not None and is_member(session.user_id)
    menu = True
    if ctx["flags"].get("notify.enabled", True) is False:
        content = f'<main class="lanstage-app">{news_views.off()}</main>'
    elif ctx["status"] == "draft" and not member:
        content, menu = f'<main class="lanstage-app">{door.not_open()}</main>', False
    else:
        try:
            ip = client_ip(request)
            check_info_access(ctx, client_ip=ip, viewer="member" if member else "guest")
            alerts = request.query_params.get("for") == "alerts"
            content = views.page(name, alerts=alerts) + views.SCRIPT
        except InfoPagesClosed:
            closed = door.closed(ctx["info_page_mode"])
            content, menu = f'<main class="lanstage-app">{closed}</main>', False
    bar = hub_bar(request, current="app", back=views.PATH, session=session, event=event)
    body = f"{bar if menu else ''}{content}"
    doc = kit_ui.document(views.title(), body, event=event, css=STYLES, surface="hub", lang=lang())
    host = (request.url.hostname or "").lower()
    headers = {
        "cache-control": "private, no-cache",
        "vary": "cookie",
        "content-security-policy": event_page_csp(new_nonce(), host, page="sign_in"),
    }
    return Response(doc, media_type="text/html", headers=headers)


ROUTES = [Route("/app", show, methods=["GET"])]
