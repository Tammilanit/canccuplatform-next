"""Notify's status for admin's control center (#744; contracts/notify.md, Status): its tile's
counts, and the People tile's arrivals. Counts only, naming nobody, so no presence data."""

from __future__ import annotations

from lanstage_kit import KitError, ServiceForbidden, is_tenant_id, tenant_scope
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .deps import deps
from .engine import iso_time


async def get_status(request: Request) -> Response:
    caller = request.state.service
    if caller != "admin":
        raise ServiceForbidden(f"module {caller} may not read notify's status")
    d = deps(request)
    tenant_id = request.query_params.get("tenant_id", "")
    ctx = await d.tenants.by_id(tenant_id) if is_tenant_id(tenant_id) else None
    if ctx is None:
        raise KitError("no such event", status=404, code="not_found")
    with tenant_scope(ctx["tenant_id"]):
        async with d.db.tenant() as conn:
            row = await conn.fetchrow(
                "SELECT (SELECT count(*) FROM notify_subscriptions) AS subscriptions,"
                " (SELECT max(done_at) FROM notify_deliveries"
                "   WHERE channel = 'push' AND status = 'sent') AS last_push,"
                " (SELECT count(*) FROM notify_check_ins WHERE purpose = 'arrival') AS arrivals"
            )
    return JSONResponse(
        {
            "push_subscriptions": row["subscriptions"],
            "last_push_at": iso_time(row["last_push"]) if row["last_push"] else None,
            "checked_in": row["arrivals"],
        }
    )


INTERNAL_ROUTES = [Route("/internal/notify/status", get_status, methods=["GET"])]
