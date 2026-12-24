"""Schedule: `/notify/schedule` and one item's page `/notify/schedule/{item_id}` (Caddy strips
`/notify`; #1556, D1 A, D6 A, D7 A, E7 of the App track's plan).

Server-rendered from the agenda's reads as the person (hub.HubReader.agenda_schedule), so it holds
no item of its own (contracts/notify.md, The hub); the follows are Notify's, the `schedule`
topic's personal part. The page answers an ETag, and a read whose answer is unchanged gets 304,
so schedule.js reads again when the page is shown and once a minute while it is (D6 A) for next
to nothing. What a guest sees follows the info-page mode and the event's status, as the front
door's (contracts/tenants.md, Info-page mode, Lifecycle).
"""

from __future__ import annotations

import gzip
import hashlib
from html import escape

from lanstage_kit import InfoPagesClosed, KitError, check_info_access, ui
from lanstage_kit.access import TenantContext
from lanstage_kit.rights import Session
from lanstage_kit.web_security import event_page_csp, new_nonce
from starlette.requests import Request
from starlette.responses import RedirectResponse, Response
from starlette.routing import Route

from . import follows
from . import front_door_views as door
from . import schedule_views as views
from .access import client_ip, is_member, tenant_ctx, tenant_of
from .config import configured, settings_ready
from .deps import deps
from .hub_frame import hub_bar, viewer
from .web import BASE, CSS, event_of

TOPIC = "schedule"
DEFAULT_LEAD = 10
SCRIPT = f'<script src="{BASE}/static/schedule.js" defer></script>'
STYLES = (*CSS, f"{BASE}/static/schedule.css")
GZIP_FROM = 1400  # bytes: below one packet, compressing saves nothing on the wire (O1)


def _respond(request: Request, html: str, status: int, tag: str | None) -> Response:
    """The page, or 304 when the browser holds this very answer; gzipped when it may be."""
    headers = {
        # The person's own stars and what runs now: revalidated each time, never shared.
        "cache-control": "private, no-cache",
        "vary": "cookie, accept-encoding",
    }
    if tag is not None:
        headers["etag"] = tag
        if request.headers.get("if-none-match") == tag:
            return Response(status_code=304, headers=headers)
    body = html.encode()
    if len(body) >= GZIP_FROM and "gzip" in request.headers.get("accept-encoding", ""):
        body = gzip.compress(body, 6)
        headers["content-encoding"] = "gzip"
    host = (request.url.hostname or "").lower()
    headers["content-security-policy"] = event_page_csp(new_nonce(), host, page="sign_in")
    return Response(body, status_code=status, media_type="text/html", headers=headers)


def _visible(request: Request, ctx: TenantContext, member: bool) -> bool:
    try:
        check_info_access(ctx, client_ip=client_ip(request), viewer="member" if member else "guest")
    except InfoPagesClosed:
        return False
    return True


def _agenda_on(ctx: TenantContext) -> bool:
    return ctx["flags"].get("agenda.enabled", True) is not False


async def _lead(request: Request) -> int:
    """The topic's `lead_minutes`, which the follow's promise names."""
    d = deps(request)
    ready = await settings_ready(d.settings)
    async with d.db.tenant() as conn:
        found = (await configured(conn, d.settings if ready else None)).get(TOPIC)
    lead = found["config"]["params"].get("lead_minutes") if found else None
    return lead if isinstance(lead, int) and not isinstance(lead, bool) else DEFAULT_LEAD


async def _followed(request: Request, session: Session | None) -> frozenset[str]:
    if session is None:
        return frozenset()
    async with deps(request).db.tenant() as conn:
        return await follows.followed(conn, session.user_id, TOPIC)


async def _content(
    request: Request, ctx: TenantContext, session: Session | None, item_id: str | None
) -> tuple[str, int, bool]:
    """The page's content, its status, and whether it draws the menu (not on a page that tells
    the visitor the event is closed to them: every entry would lead to the same refusal)."""
    member = session is not None and is_member(session.user_id)
    if ctx["status"] == "draft" and not member:
        return views.state(door.not_open()), 200, False
    if not _visible(request, ctx, member):
        return views.state(door.closed(ctx["info_page_mode"])), 200, False
    if not _agenda_on(ctx):
        return views.off(), 200, True
    d = deps(request)
    if d.hub is None:
        return views.down(), 503, True
    # A cookie admin could not vouch for (admin down) reads as a guest, as the page does: the
    # agenda would refuse it and fail the read (hub_frame.viewer).
    cookie = request.headers.get("cookie") if session is not None else None
    read = await d.hub.agenda_schedule(request.headers.get("host", ""), cookie, client_ip(request))
    if read["state"] == "closed":
        return views.state(door.closed(ctx["info_page_mode"])), 200, False
    if read["state"] != "ok":
        return views.down(), 503, True
    viewer_kind: views.Viewer = "member" if member else "guest" if session is None else "outsider"
    seen = views.Seen(
        items=read["items"],
        kinds=read["kinds"],
        zone=ctx["time_zone"],
        now=d.now(),
        followed=await _followed(request, session) if member else frozenset(),
        viewer=viewer_kind,
        lead=await _lead(request),
        readonly=ctx["status"] == "archived",
    )
    q = request.query_params
    kind = q.get("kind") or None
    if kind == views.FOLLOWED and viewer_kind != "member":
        kind = None
    body = views.page(seen, q.get("day") or None, kind, item_id)
    missing = item_id is not None and all(str(i["id"]) != item_id for i in seen.items)
    status = 404 if missing else 200
    lead = []
    if ctx["status"] == "draft":
        lead.append(door.draft_notice())
    if ctx["status"] == "archived":
        lead.append(ui.notice("info", "The event has ended", "Its schedule stays here to read."))
    return "".join(lead) + body, status, True


async def _show(request: Request, item_id: str | None) -> Response:
    ctx = tenant_of(request)
    session = await viewer(request)
    content, status, menu = await _content(request, ctx, session, item_id)
    event = await event_of(request)
    path = views.item_path(item_id) if item_id else views.BASE
    back = path + (f"?{request.url.query}" if request.url.query else "")
    bar = (
        hub_bar(request, current="schedule", back=back, session=session, event=event)
        if menu
        else ""
    )
    # The tag covers all that the answer shows, so an unchanged read is a 304. The page carries
    # it too: schedule.js starts from it, so its first read after a load can be a 304 as well
    # (`no-store` keeps the browser from sending its own).
    tag = 'W/"' + hashlib.sha256((bar + content).encode()).hexdigest()[:32] + '"'
    main = f'<main class="lanstage-sched-page" data-etag="{escape(tag)}">'
    body = f"{bar}{main}{content}</main>{SCRIPT}"
    title = "Schedule"
    doc = ui.document(title, body, event=event, css=STYLES, surface="hub")
    return _respond(request, doc, status, tag)


async def schedule(request: Request) -> Response:
    return await _show(request, None)


async def item(request: Request) -> Response:
    return await _show(request, request.path_params["item_id"])


async def follow(request: Request) -> Response:
    """The star without the script: follow or unfollow, then back to where it was tapped. A guest
    is sent to sign in and comes back to the item; a signed-in outsider to the item, which says
    following is for members (P11: today's membership seam)."""
    ctx = await tenant_ctx(request)
    item_id = request.path_params["item_id"]
    path = views.item_path(item_id)
    form = await request.form()
    back = str(form.get("back") or "")
    back = back if back.startswith(views.BASE) and "//" not in back else path
    session = await viewer(request)
    if session is None:
        return RedirectResponse(views.sign_in_to(path), status_code=303)
    if not is_member(session.user_id):
        return RedirectResponse(path, status_code=303)
    if ctx["status"] == "archived" or not follows.ENTITY_ID.fullmatch(item_id):
        return RedirectResponse(back, status_code=303)
    d = deps(request)
    async with d.db.tenant() as conn:
        if form.get("follow") == "1":
            # The API's checks (contracts/notify.md, Follows), and the run of show on: a follow
            # that could never tell anything would only count toward the limit.
            if not _agenda_on(ctx) or not await follows.followable(conn, d, TOPIC):
                return RedirectResponse(back, status_code=303)
            try:
                await follows.add(conn, session.user_id, TOPIC, item_id, d.now())
            except KitError:
                pass  # the limit (contracts/notify.md, Follows): the star stays as it was
        else:
            await follows.remove(conn, session.user_id, TOPIC, item_id)
    return RedirectResponse(back, status_code=303)


async def old_link(request: Request) -> Response:
    """Notifications sent before Schedule existed link `/notify/agenda/…`: they land here."""
    item_id = request.path_params.get("item_id")
    return RedirectResponse(views.item_path(item_id) if item_id else views.BASE, status_code=308)


ROUTES = [
    Route("/schedule", schedule, methods=["GET"]),
    Route("/schedule/{item_id}", item, methods=["GET"]),
    Route("/schedule/{item_id}/follow", follow, methods=["POST"]),
    Route("/agenda", old_link, methods=["GET"]),
    Route("/agenda/{item_id}", old_link, methods=["GET"]),
]
