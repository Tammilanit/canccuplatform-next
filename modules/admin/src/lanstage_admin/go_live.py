"""`POST /admin/go-live` (#1599; the hardening plan's U4, drawing golive-390): the control
center's Go live. With things left it asks once, on the page (`/admin/?go-live=ask`), naming
them; "Go live anyway" posts again with `anyway=1`. With nothing left it goes live at once. It
never blocks and asks for no reason: the move itself is tenants' `POST
/api/tenants/current/status`, as the person, whose right and revision decide it."""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Collection, Mapping
from typing import Any

from lanstage_kit import KitError, MissingRight
from lanstage_kit.rights import Session
from lanstage_kit.ui import modules_off
from starlette.requests import Request
from starlette.responses import RedirectResponse, Response
from starlette.routing import Route

from .event_owners import TenantsApi
from .pages import BASE
from .ready_list import LIFECYCLE
from .ready_reads import Readiness

STATUS = "/api/tenants/current/status"
ReadReadiness = Callable[[str | None, object, Collection[str]], Awaitable[Readiness | None]]


def go_live_route(
    signed_in: Callable[[Request], Awaitable[Session | None]],
    tenants: TenantsApi | None,
    readiness: ReadReadiness,
    event_context: Callable[[Request], Awaitable[Mapping[str, Any] | None]],
) -> Route:
    async def go_live(request: Request) -> Response:
        session = await signed_in(request)
        if session is None:
            return RedirectResponse(f"{BASE}/sign-in", status_code=303)
        if not session.has(LIFECYCLE):
            raise MissingRight("going live is the event admins'")
        if tenants is None:
            raise KitError("no tenants API", status=503, code="tenants_unavailable")
        form = await request.form()
        event: dict[str, Any] = await tenants.call(request, "GET")
        if event.get("status") == "draft" and form.get("anyway") != "1":
            context = await event_context(request)
            tenant = context["tenant_id"] if context else None
            off = modules_off(context["flags"]) if context else ()
            found = await readiness(tenant, "draft", off)
            if found is not None and found.left():
                return RedirectResponse(f"{BASE}/?go-live=ask", status_code=303)
        if event.get("status") == "draft":
            try:
                body = {"status": "live", "revision": event.get("revision")}
                await tenants.call(request, "POST", body, path=STATUS)
            except KitError as exc:
                # Moved meanwhile (another tab, the superadmin): the page shows where it is now.
                if exc.code not in ("version_conflict", "invalid_transition"):
                    raise
        return RedirectResponse(f"{BASE}/", status_code=303)

    return Route("/go-live", go_live, methods=["POST"])
