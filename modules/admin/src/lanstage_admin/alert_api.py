"""The alerts API (contracts/admin.md, Alerts and incidents): an event's incidents on its hostname
(rights `admin.health.read`, `admin.alerts.ack`, `admin.alerts.mute`, `admin.alerts.write`, U1),
the platform's on the superadmin hostname for a superadmin, and the "Alerts on until …" day."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from datetime import UTC, date, datetime
from typing import Any

from lanstage_kit import KitError, MissingRight, require_tenant
from lanstage_kit.rights import Session
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .alert_delivery import Delivery, shown
from .alert_engine import AlertEngine, mute_until
from .alert_kinds import KINDS, words
from .alert_rules import Incident
from .alert_settings import KEYS, values_of
from .alert_store import Scope
from .alert_window import AlertsUntilInvalid, check_alerts_until
from .event_zone import KEY as ZONE_KEY
from .service import Service

Need = Callable[[Request, str], Awaitable[Session]]
PlatformSession = Callable[[Request], Awaitable[Session]]
PAGE = 25


def bad(message: str) -> KitError:
    return KitError(message, status=400, code="invalid_request")


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def incident_json(inc: Incident, delivery: Delivery | None = None) -> dict[str, Any]:
    """`delivery`: the newest of its deliveries, which says whether Discord has it (#1303)."""
    said = words(inc.kind, inc.name, subject=inc.subject, parts=inc.parts, detail=inc.detail)
    return {
        "id": inc.id,
        "kind": inc.kind,
        "subject": inc.subject,
        "state": "keeps_changing" if inc.keeps_changing else inc.state,
        "badge": "Keeps changing" if inc.keeps_changing else KINDS[inc.kind].badge,
        "title": said.title,
        "still_works": said.still_works,
        "to_check": list(said.to_check),
        "audience": inc.audience,
        "parts": list(inc.parts),
        "opened_at": inc.opened_at.isoformat(),
        "closed_at": _iso(inc.closed_at),
        "sent": inc.told_at is not None,
        "delivery": shown(delivery),
        "acked_at": _iso(inc.acked_at),
        "acked_by": inc.acked_by,
        "ack_note": inc.ack_note,
        "muted_until": _iso(inc.muted_until),
        "reminders": inc.reminders,
        "timeline": list(inc.timeline),
    }


async def _body(request: Request) -> dict[str, Any]:
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not isinstance(body, dict):
        raise bad("the body is a JSON object")
    return body


def _note(body: dict[str, Any]) -> str | None:
    note = body.get("note")
    if note is not None and (not isinstance(note, str) or len(note) > 500):
        raise bad("note: at most 500 characters")
    return note or None


def alert_routes(
    engine: AlertEngine,
    service: Service,
    need: Need,
    platform_session: PlatformSession,
    event_zone: Callable[[str], Awaitable[str]],
) -> list[Route]:
    """`event_zone` names the event's time zone, for a mute "until 06:00"."""

    async def scope_of(request: Request, right: str | None) -> tuple[Scope, Session]:
        if request.url.path.startswith("/api/admin/platform/"):
            return None, await platform_session(request)
        assert right is not None
        session = await need(request, right)
        return require_tenant(), session

    async def list_incidents(request: Request) -> Response:
        scope, _ = await scope_of(request, "admin.health.read")
        closed = request.query_params.get("state", "open") == "closed"
        raw = request.query_params.get("before")
        try:
            before = datetime.fromisoformat(raw) if raw else None
        except ValueError as exc:
            raise bad("before: a time") from exc
        found = await engine.store.incidents(
            scope,
            closed=closed,
            before=before,
            limit=PAGE,
            before_id=request.query_params.get("before_id") or None,
        )
        newest = await engine.deliveries.newest(scope, [i.id for i in found])
        return JSONResponse(
            {
                "incidents": [incident_json(i, newest.get(i.id)) for i in found],
                "in_window": await engine.in_window(scope),
            }
        )

    async def read_incident(request: Request) -> Response:
        scope, _ = await scope_of(request, "admin.health.read")
        found = await engine.store.incident(scope, request.path_params["id"])
        if found is None:
            raise KitError("no such incident", status=404, code="not_found")
        newest = await engine.deliveries.newest(scope, [found.id])
        return JSONResponse(incident_json(found, newest.get(found.id)))

    async def ack_incident(request: Request) -> Response:
        scope, session = await scope_of(request, "admin.alerts.ack")
        note = _note(await _body(request))
        inc = await engine.ack(scope, request.path_params["id"], session.user_id, note)
        return JSONResponse(incident_json(inc))

    async def mute_incident(request: Request) -> Response:
        scope, session = await scope_of(request, "admin.alerts.mute")
        body = await _body(request)
        inc = await mute_for(
            engine,
            event_zone,
            scope,
            request.path_params["id"],
            body.get("for"),
            session.user_id,
            _note(body),
        )
        return JSONResponse(incident_json(inc))

    async def unmute_incident(request: Request) -> Response:
        scope, session = await scope_of(request, "admin.alerts.mute")
        inc = await engine.mute(scope, request.path_params["id"], None, session.user_id, None)
        return JSONResponse(incident_json(inc))

    async def get_alert_settings(request: Request) -> Response:
        await need(request, "admin.health.read")
        version, stored = await service.store.get_settings("admin")
        return JSONResponse(
            {
                "settings_version": version,
                "values": values_of(stored),
                "in_window": await engine.in_window(require_tenant()),
            }
        )

    async def put_alert_settings(request: Request) -> Response:
        session = await need(request, "admin.alerts.write")
        body = await _body(request)
        values, version = body.get("values"), body.get("settings_version")
        if not isinstance(values, dict) or not isinstance(version, int):
            raise bad("body needs settings_version and values")
        if not set(values) <= set(KEYS):
            raise bad(f"only the alert settings: {', '.join(sorted(set(values) - set(KEYS)))}")
        return JSONResponse(await save_settings(engine, service, session.user_id, version, values))

    async def get_platform_alerts(request: Request) -> Response:
        await platform_session(request)
        return JSONResponse(await platform_alerts(engine))

    async def put_platform_alerts(request: Request) -> Response:
        session = await platform_session(request)
        await set_alerts_until(engine, session.user_id, (await _body(request)).get("alerts_until"))
        return JSONResponse(await platform_alerts(engine))

    routes = []
    for prefix in ("/api/admin", "/api/admin/platform"):
        routes += [
            Route(f"{prefix}/incidents", list_incidents, methods=["GET"]),
            Route(f"{prefix}/incidents/{{id}}", read_incident, methods=["GET"]),
            Route(f"{prefix}/incidents/{{id}}/ack", ack_incident, methods=["POST"]),
            Route(f"{prefix}/incidents/{{id}}/mute", mute_incident, methods=["POST"]),
            Route(f"{prefix}/incidents/{{id}}/unmute", unmute_incident, methods=["POST"]),
        ]
    return [
        *routes,
        Route("/api/admin/alerts/settings", get_alert_settings, methods=["GET"]),
        Route("/api/admin/alerts/settings", put_alert_settings, methods=["PUT"]),
        Route("/api/admin/platform/alerts", get_platform_alerts, methods=["GET"]),
        Route("/api/admin/platform/alerts", put_platform_alerts, methods=["PUT"]),
    ]


async def platform_alerts(engine: AlertEngine) -> dict[str, Any]:
    until = await engine.store.alerts_until()
    if until is not None and until[0] < engine.clock().astimezone(UTC).date():
        until = None  # ran out: it ends by itself
    return {
        "alerts_until": until[0].isoformat() if until else None,
        "in_window": await engine.in_window(None),
    }


async def mute_for(
    engine: AlertEngine,
    event_zone: Callable[[str], Awaitable[str]],
    scope: Scope,
    incident_id: str,
    choice: object,
    user: str,
    note: str | None,
) -> Incident:
    """A mute by one of U7's choices; "until 06:00" in the event's time zone (UTC for the
    platform), "until the event ends" by the live event's end."""
    if not isinstance(choice, str):
        raise bad("for: 15m, 1h, until_0600 or event_end")
    live = await engine.others.live()
    ends = live[scope].ends_at if scope is not None and scope in live else None
    zone = await event_zone(scope) if scope is not None else "UTC"
    until = mute_until(choice, engine.clock(), zone, ends)
    return await engine.mute(scope, incident_id, until, user, note)


def _changes(stored: dict[str, Any], values: dict[str, Any]) -> dict[str, Any]:
    old, new = values_of(stored), values_of(values)
    return {k: {"old": old[k], "new": new[k]} for k in KEYS if old[k] != new[k]}


async def _audit_settings(
    engine: AlertEngine, user: str, held: int, version: int, changes: dict[str, Any]
) -> None:
    if changes and held == version:
        # Audited before it commits (engine.audited_change); a save the version check will
        # refuse (409) is no change to audit.
        await engine.audited_change(
            require_tenant(), user, "admin.alert_settings.changed", "admin", changes
        )


async def save_settings(
    engine: AlertEngine, service: Service, user: str, version: int, values: dict[str, Any]
) -> dict[str, Any]:
    """Save the alert settings among admin's own (the event's time zone is tenants', never
    stored here) and audit what changed, as one `admin.alert_settings.changed`."""
    held, stored = await service.store.get_settings("admin")
    merged = {k: v for k, v in stored.items() if k != ZONE_KEY} | values
    service.check_settings("admin", merged)
    await _audit_settings(engine, user, held, version, _changes(stored, merged))
    saved = await service.put_settings("admin", version, merged, user)
    return {"settings_version": saved["settings_version"], "values": values_of(saved["values"])}


async def guard_settings(
    engine: AlertEngine,
    service: Service,
    session: Session,
    version: int,
    values: dict[str, Any],
    *,
    refuse: bool,
) -> dict[str, Any]:
    """The admin settings a save of all of them (`PUT /api/admin/settings/admin`, a profile
    import) may store: a changed alert setting needs `admin.alerts.write` and is audited first,
    as `save_settings` does. Without the right the `PUT` is refused (`refuse`) and an import
    keeps the event's own alert settings."""
    held, stored = await service.store.get_settings("admin")
    changes = _changes(stored, values)
    if not changes:
        return values
    if not session.has("admin.alerts.write"):
        if refuse:
            raise MissingRight("admin.alerts.write changes the alert settings")
        kept = {k: stored[k] for k in KEYS if k in stored}
        return {k: v for k, v in values.items() if k not in KEYS} | kept
    await _audit_settings(engine, session.user_id, held, version, changes)
    return values


async def set_alerts_until(engine: AlertEngine, user: str, raw: object) -> None:
    """The platform's "Alerts on until …" day (D25), or none; audited when it changes."""
    day: date | None = None
    if raw is not None and raw != "":
        try:
            day = check_alerts_until(
                date.fromisoformat(str(raw)), engine.clock().astimezone(UTC).date()
            )
        except (ValueError, AlertsUntilInvalid) as exc:
            raise bad(f"alerts_until: a day from today to 14 days ahead ({exc})") from exc
    was = await engine.store.alerts_until()
    old = was[0].isoformat() if was else None
    new = day.isoformat() if day else None
    if old != new:
        await engine.audited_change(
            None,
            user,
            "admin.platform_alerts.changed",
            "alerts_until",
            {"alerts_until": {"old": old, "new": new}},
        )
    await engine.store.set_alerts_until(day, user, engine.clock())
