"""The dev-only test-run cleanup (#1034; contracts/notify.md, Dev only: the test-run cleanup).

Notify keeps no tournament id: a notification names the bus event it came from. So the tournament
sends the envelope ids of the run's events, and their notifications go for every recipient (the
event-wide ones too), with their deliveries and dedupe keys. The simulated people (`sim-…`, made
for the run) lose everything, as their own delete does (me.forget_person). Real people keep the
rest. Only on a dev server and only for the tournament.

#1084: agenda's events about the run's items count as the run's too (the public schedule
notifications come from them). The residue also counts a notification about one of the run's
sessions, matches or items (`entity_id`, or its link), so an event the scope misses shows as not
clean."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from lanstage_kit import KitError, ServiceForbidden, is_tenant_id, tenant_scope
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .deps import deps
from .me import forget_person

# A dedupe key is the topic and the trigger's values joined by \x1f; the event id is one of them.
ROWS = [
    ("notify_notifications", "source_event_id = ANY($1::text[])"),
    ("notify_dedupe", "key LIKE ANY(SELECT '%' || chr(31) || e || '%' FROM unnest($1::text[]) e)"),
]
SECOND = {
    "notify_notifications": "entity_id = ANY($2::text[])"
    " OR coalesce(url, '') LIKE ANY(SELECT '%' || i || '%' FROM unnest($2::text[]) i)",
}


@dataclass
class Scope:
    tenant: str
    events: list[str]
    sims: list[str]
    about: list[str]
    """The run's sessions, matches and items: the residue's second path."""


async def _scope(request: Request) -> Scope:
    if request.state.service != "tournament":
        raise ServiceForbidden(f"module {request.state.service} may not call this")
    body: Any = await request.json()

    def ids(name: str) -> list[str]:
        value = body.get(name) if isinstance(body, dict) else None
        if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
            raise KitError(f"`{name}` is a list of ids", status=400, code="invalid_request")
        return value

    tenant_id = request.query_params.get("tenant_id", "")
    d = deps(request)
    if not is_tenant_id(tenant_id) or await d.tenants.by_id(tenant_id) is None:
        raise KitError("event not found", status=404, code="not_found")
    about = [*ids("session_ids"), *ids("match_ids"), *ids("agenda_item_ids")]
    events = [*ids("event_ids"), *ids("agenda_event_ids")]
    return Scope(tenant_id, events, ids("sim_user_ids"), [i for i in about if i])


async def _run(request: Request, drop: bool) -> dict[str, int]:
    s = await _scope(request)
    out: dict[str, int] = {}

    def add(counts: dict[str, int]) -> None:
        for table, n in counts.items():
            if n > 0:
                out[table] = out.get(table, 0) + n

    with tenant_scope(s.tenant):
        async with deps(request).db.tenant() as conn:
            for table, where in ROWS:
                if drop:
                    sql, args = f"DELETE FROM {table} WHERE {where} RETURNING 1", [s.events]
                elif table in SECOND:
                    sql = f"SELECT 1 FROM {table} WHERE ({where}) OR ({SECOND[table]})"
                    args = [s.events, s.about]
                else:
                    sql, args = f"SELECT 1 FROM {table} WHERE {where}", [s.events]
                add({table: len(await conn.fetch(sql, *args))})
            for user in s.sims:
                add(await forget_person(conn, user, count_only=not drop))
    return out


async def cleanup(request: Request) -> Response:
    return JSONResponse({"removed": await _run(request, drop=True)})


async def residue(request: Request) -> Response:
    return JSONResponse({"left": await _run(request, drop=False)})


ROUTES = [
    Route("/internal/notify/dev/cleanup", cleanup, methods=["POST"]),
    Route("/internal/notify/dev/residue", residue, methods=["POST"]),
]
