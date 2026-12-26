"""`GET /internal/tenants/readiness` (contracts/tenants.md, For admin; #1599): what admin's
"Before the doors open" asks of the event's own record. The venue's Wi-Fi with a name and a
password (attendees ask for it first at the door), and the doors' time, the event's `starts_at`,
which the control center counts down to."""

from __future__ import annotations

from typing import Any

from lanstage_kit.readiness import Fix, ReadinessCheck, only_admin, readiness_body
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import core, model
from .deps import deps

VENUE_WRITE = "tenants.venue_info.write"
EVENT_WRITE = "tenants.event.write"


def _has_wifi(row: Any) -> bool:
    return any(w.get("ssid") and w.get("password") for w in (model.wifi_of(row) if row else []))


def checks(tenant: Any, venue_info: Any) -> list[ReadinessCheck]:
    return [
        ReadinessCheck(
            id="tenants.wifi",
            name="Wi-Fi",
            severity="minor",
            ready=_has_wifi(venue_info),
            text="The Wi-Fi has no name and password",
            why="It is the first thing people ask for at the door.",
            read_right=VENUE_WRITE,
            fix=Fix("/admin/event#venue", "Add the Wi-Fi", VENUE_WRITE),
        ),
        ReadinessCheck(
            id="tenants.doors",
            name="doors' time",
            severity="serious",
            ready=tenant["starts_at"] is not None,
            text="The doors' time is not set",
            why="The run of show, the screens and the reminders count from it.",
            read_right=EVENT_WRITE,
            fix=Fix("/admin/event#basics", "Set the time", EVENT_WRITE),
        ),
    ]


async def readiness(request: Request) -> Response:
    only_admin(request.state.service)
    tid = model.check_tenant_id(request.query_params.get("tenant_id"))
    async with deps(request).db.tenant(tid) as conn:
        tenant = await core.tenant_row(conn, tid)  # 404 for a deleted or unknown event
        venue_info = await conn.fetchrow("SELECT wifi FROM venue_info")
    return JSONResponse(readiness_body(checks(tenant, venue_info)))


ROUTES = [Route("/internal/tenants/readiness", readiness, methods=["GET"])]
