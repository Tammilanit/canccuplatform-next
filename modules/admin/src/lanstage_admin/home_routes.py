"""`/admin/` by role (#744; the admin control room brief, U3): the owner and organisers land on the
control center, everyone else with a role on the crew desk, which `/admin/desk` opens for anyone
with a role (organisers too). Without a role, "No role yet" on the sign-in page, as before.

Neither path is a tenant path (tenancy.py): the sign-in hostname serves `/admin/` too, so the
event comes from the request's hostname here, and a hostname that is no event's reads nothing.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Mapping
from typing import Any

from lanstage_kit import KitError, TenantResolver
from lanstage_kit.rights import Session
from lanstage_kit.ui import esc, menu_for
from starlette.requests import Request
from starlette.responses import RedirectResponse, Response
from starlette.routing import Route

from .alert_engine import AlertEngine
from .alert_rules import Incident
from .control_center import control_center_view, is_organiser
from .crew_desk import desk_view
from .event_owners import ScreenApi, TenantsApi
from .home_page import EVENT_RIGHTS, may_see_screens
from .pages import BASE, event_of, page
from .parts_api import PartsApi, Reads

CENTER_ABOUT = "The event right now: what runs, what needs you, and every part at a glance."
DESK_ABOUT = "Today's run of show, with the controls your role allows."


async def event_context(request: Request) -> Mapping[str, Any] | None:
    """The request's event as the resolver knows it (its id and time zone), when its hostname
    is one."""
    resolver: TenantResolver | None = getattr(request.app.state, "tenants", None)
    if resolver is None:
        return None
    try:
        found = await resolver.resolve(request.headers.get("host"))
    except KitError:
        return None
    return found.context


def home_routes(
    read_session: Callable[[str | None], Awaitable[Session]],
    tenants: TenantsApi | None,
    screen: ScreenApi | None,
    parts: PartsApi | None,
    alerts: AlertEngine,
) -> list[Route]:
    async def signed_in(request: Request) -> Session | None:
        session = await read_session(request.headers.get("cookie"))
        return session if menu_for(session) else None

    async def incidents(session: Session, tenant: str | None) -> list[Incident] | None:
        """The event's open incidents for whoever may open Health; None hides the section."""
        if tenant is None or not session.has("admin.health.read"):
            return None
        return list((await alerts.store.open_incidents(tenant)).values())

    async def reads(tenant: str | None) -> Reads:
        if tenant is None or parts is None:
            return Reads(None, {}, None)
        return await parts.read(tenant)

    async def center(request: Request, session: Session) -> Response:
        context = await event_context(request)
        tenant = context["tenant_id"] if context else None
        zone = str(context.get("time_zone") or "UTC") if context else "UTC"
        event: Mapping[str, Any] | None = None
        if any(session.has(r) for r in EVENT_RIGHTS):
            event = await tenants.read(request) if tenants else None
            if event is None:  # tenants' answer for everyone, as the shell's header has it
                known = await event_of(request)
                event = vars(known) if known else None
        zones = None
        if may_see_screens(session) and screen is not None and tenant is not None:
            zones = await screen.zones(tenant)
        body = control_center_view(
            session,
            event,
            await reads(tenant),
            await incidents(session, tenant),
            zones,
            alerts.clock(),
            zone,
        )
        return await page(
            request,
            "Control center",
            body,
            session=session,
            current="home",
            description_html=esc(CENTER_ABOUT),
        )

    async def desk(request: Request, session: Session, current: str | None) -> Response:
        context = await event_context(request)
        tenant = context["tenant_id"] if context else None
        zone = str(context.get("time_zone") or "UTC") if context else "UTC"
        items = await parts.items(tenant) if parts is not None and tenant is not None else None
        body = desk_view(session, items, await incidents(session, tenant), alerts.clock(), zone)
        return await page(
            request,
            "Crew desk",
            body,
            session=session,
            current=current,
            description_html=esc(DESK_ABOUT),
        )

    async def index(request: Request) -> Response:
        session = await signed_in(request)
        if session is None:
            return RedirectResponse(f"{BASE}/sign-in", status_code=303)
        if is_organiser(session):
            return await center(request, session)
        return await desk(request, session, "home")

    async def desk_page(request: Request) -> Response:
        session = await signed_in(request)
        if session is None:
            return RedirectResponse(f"{BASE}/sign-in", status_code=303)
        return await desk(request, session, None)

    return [Route("/", index), Route("/desk", desk_page, methods=["GET"])]
