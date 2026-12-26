"""`/admin/` by role (#744; the admin control room brief, U3): the owner and organisers land on the
control center, everyone else with a role on the crew desk, which `/admin/desk` opens for anyone
with a role (organisers too). Without a role, "No role yet" on the sign-in page, as before.

Neither path is a tenant path (tenancy.py): the sign-in hostname serves `/admin/` too, so the
event comes from the request's hostname here, and a hostname that is no event's reads nothing.
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable, Collection, Mapping
from datetime import date
from typing import Any

from lanstage_kit import KitError, TenantResolver
from lanstage_kit.rights import Session
from lanstage_kit.ui import menu_for, modules_off
from starlette.requests import Request
from starlette.responses import RedirectResponse, Response
from starlette.routing import Route

from .alert_engine import AlertEngine
from .alert_facts import showing
from .control_center import Home, control_center_head, control_center_view, is_organiser
from .crew_desk import desk_head, desk_view
from .desk_sheet import event_days
from .event_owners import TenantsApi
from .go_live import go_live_route
from .home_needs import FOOD_RIGHTS, Need, food_needs, incident_needs
from .home_page import EVENT_RIGHTS
from .pages import BASE, event_of, page
from .parts_api import PartsApi, Reads
from .ready_list import ready_section
from .ready_reads import Readiness, Users, read_readiness

FLAGS = "/api/tenants/current/flags"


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


def _day(raw: str | None) -> date | None:
    try:
        return date.fromisoformat(raw) if raw else None
    except ValueError:
        return None


def _minutes(raw: str | None) -> int | None:
    # isdigit() alone takes "²", which int() refuses.
    return int(raw) if raw and raw.isascii() and raw.isdigit() else None


async def needs_of(
    alerts: AlertEngine,
    session: Session,
    tenant: str | None,
    food: Mapping[str, Any] | None,
    zone: str,
    off: Collection[str] = (),
) -> list[Need] | None:
    """Health's open incidents for whoever may open Health, but those of a part switched off
    (`off`, #745), and Food's orders waiting to be called in for its crew; None hides the band
    from someone who may see neither, and from Food's crew without Health while Food does not
    answer."""
    now = alerts.clock()
    found = food_needs(session, food, now, zone)
    if tenant is not None and session.has("admin.health.read"):
        incidents = showing(await alerts.store.open_incidents(tenant), off).values()
        return incident_needs(incidents, now, zone) + found
    # Without Food's answer admin does not know whether an order waits: no band, not "nothing".
    food_crew = any(session.has(r) for r in FOOD_RIGHTS)
    return found if food is not None and food_crew else None


async def _nothing() -> dict[str, Any] | None:
    return None


async def desk_reads(
    session: Session, tenant: str | None, parts: PartsApi | None
) -> tuple[list[dict[str, Any]] | None, dict[str, Any] | None]:
    """The agenda's items and, for Food's crew, Food's status, asked at once (contracts/admin.md):
    the desk waits for the slower read, never for both in a row."""
    if parts is None or tenant is None:
        return None, None
    food = any(session.has(r) for r in FOOD_RIGHTS)
    items, status = await asyncio.gather(
        parts.items(tenant), parts.status("pizza", tenant) if food else _nothing()
    )
    return items, status


async def _nobody() -> list[tuple[Any, str | None]]:
    return []


def home_routes(
    read_session: Callable[[str | None], Awaitable[Session]],
    tenants: TenantsApi | None,
    parts: PartsApi | None,
    alerts: AlertEngine,
    users: Users = _nobody,
) -> list[Route]:
    async def signed_in(request: Request) -> Session | None:
        session = await read_session(request.headers.get("cookie"))
        return session if menu_for(session) else None

    async def reads(tenant: str | None) -> Reads:
        if tenant is None or parts is None:
            return Reads(None)
        return await parts.read(tenant)

    async def readiness(
        tenant: str | None, status: object, off: Collection[str]
    ) -> Readiness | None:
        """Only while the event is a draft (#1599): the list goes away once it is live."""
        if tenant is None or status != "draft":
            return None
        return await read_readiness(parts, tenant, off, users)

    async def center(request: Request, session: Session) -> Response:
        context = await event_context(request)
        tenant = context["tenant_id"] if context else None
        zone = str(context.get("time_zone") or "UTC") if context else "UTC"
        off = modules_off(context["flags"]) if context else ()
        event: Mapping[str, Any] | None = None
        flags: Mapping[str, Any] | None = None
        if any(session.has(r) for r in EVENT_RIGHTS):
            event = await tenants.read(request) if tenants else None
            if event is None:  # tenants' answer for everyone, as the shell's header has it
                known = await event_of(request)
                event = vars(known) if known else None
            flags = await tenants.read(request, FLAGS) if tenants else None
        # The event's own answer first: the resolver's copy may lag a status just changed.
        status = (event or context or {}).get("status")
        got, ready = await asyncio.gather(reads(tenant), readiness(tenant, status, off))
        home = Home(
            event,
            flags,
            got,
            await needs_of(alerts, session, tenant, got.status.get("pizza"), zone, off),
            session.has("admin.health.read"),
            readiness=ready,
            ask=request.query_params.get("go-live") == "ask",
        )
        now = alerts.clock()
        return await page(
            request,
            "Control center",
            control_center_view(session, home, now, zone),
            session=session,
            current="home",
            own_head=control_center_head(session, home, now, zone),
        )

    async def desk(request: Request, session: Session) -> Response:
        context = await event_context(request)
        tenant = context["tenant_id"] if context else None
        zone = str(context.get("time_zone") or "UTC") if context else "UTC"
        off = modules_off(context["flags"]) if context else ()
        status = context.get("status") if context else None
        (items, food), ready = await asyncio.gather(
            desk_reads(session, tenant, parts), readiness(tenant, status, off)
        )
        known = await event_of(request)
        days = event_days(known.starts_at, known.ends_at, zone) if known else []
        q = request.query_params
        day = _day(q.get("day"))
        day = day if day in days else None
        body = (ready_section(session, ready) if ready else "") + desk_view(
            session,
            items,
            await needs_of(alerts, session, tenant, food, zone, off),
            alerts.clock(),
            zone,
            health=session.has("admin.health.read"),
            day=day,
            days=days,
            delay=q.get("delay"),
            minutes=_minutes(q.get("minutes")),
            off=off,
        )
        return await page(
            request,
            "Crew desk",
            body,
            session=session,
            current="desk",
            own_head=desk_head(alerts.clock(), zone, day, days),
        )

    async def index(request: Request) -> Response:
        session = await signed_in(request)
        if session is None:
            return RedirectResponse(f"{BASE}/sign-in", status_code=303)
        if is_organiser(session):
            return await center(request, session)
        return await desk(request, session)

    async def desk_page(request: Request) -> Response:
        session = await signed_in(request)
        if session is None:
            return RedirectResponse(f"{BASE}/sign-in", status_code=303)
        return await desk(request, session)

    return [
        Route("/", index),
        Route("/desk", desk_page, methods=["GET"]),
        go_live_route(signed_in, tenants, readiness, event_context),
    ]
