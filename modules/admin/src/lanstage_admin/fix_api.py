"""The fixes' JSON API (#1304, contracts/admin.md, Fixes): a part's guard, Restart and Logs, the
rules and the fix log on the superadmin hostname for a superadmin's session only; a screen's
Reload and Identify and the bot's Reconnect on the event's hostname, each with its right."""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from lanstage_kit import KitError, require_tenant
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .alert_pages import Need, PlatformSession
from .fix_actions import ConfirmRequired, FixActions, work_json
from .fix_rules import RULES
from .fix_store import FixRow, switch_on

LOG_DAY = timedelta(hours=24)
SCREEN_RIGHT = "screen.devices.write"  # Screen's own right for its commands (contracts/screen.md)
BOT_RIGHT = "admin.rights.write"  # the event-admin role, which writes the bot's connection


def fix_json(row: FixRow) -> dict[str, Any]:
    return {
        "id": row.id,
        "at": row.at.isoformat(),
        "subject": row.subject,
        "name": row.name,
        "action": row.action,
        "result": row.result,
        "detail": row.detail,
        "rule": row.rule,
        "actor_user_id": row.actor_user_id,
        "automatic": row.automatic,
    }


async def rules_json(actions: FixActions) -> list[dict[str, Any]]:
    switches = await actions.engine.store.switches()
    out = []
    for rule in RULES.values():
        entry: dict[str, Any] = {
            "key": rule.key,
            "title": rule.title,
            "scope": rule.scope,
            "action": rule.action,
            "on": switch_on(switches, rule.key),
            "when": rule.when,
            "then": rule.then,
        }
        if rule.key == "restart_down_part":
            entry["parts"] = {p: switch_on(switches, rule.key, p) for p in sorted(actions.parts())}
        out.append(entry)
    return out


async def body_of(request: Request) -> dict[str, Any]:
    try:
        body = await request.json()
    except ValueError:
        body = {}
    return body if isinstance(body, dict) else {}


def fix_routes(actions: FixActions | None, need: Need, platform: PlatformSession) -> list[Route]:
    if actions is None:
        return []

    async def guard(request: Request) -> Response:
        await platform(request)
        work = await actions.guard(request.path_params["part"])
        return JSONResponse({"live": work_json(work), "confirm": bool(work)})

    async def restart(request: Request) -> Response:
        session = await platform(request)
        typed = (await body_of(request)).get("confirm")
        try:
            row = await actions.restart(
                session.user_id,
                request.path_params["part"],
                typed if isinstance(typed, str) else None,
            )
        except ConfirmRequired as exc:
            body = exc.to_body() | {"live": work_json(exc.work)}
            return JSONResponse(body, status_code=exc.status)
        return JSONResponse(fix_json(row))

    async def logs(request: Request) -> Response:
        session = await platform(request)
        part = request.path_params["part"]
        return JSONResponse({"part": part, "lines": await actions.logs(session.user_id, part)})

    async def fixes(request: Request) -> Response:
        await platform(request)
        since = actions.alerts.clock() - LOG_DAY
        rows: list[tuple[str | None, FixRow]] = [
            (None, r) for r in await actions.engine.store.log(None, since)
        ]
        for tenant in await actions.alerts.store.alert_tenants():
            rows += [(tenant, r) for r in await actions.engine.store.log(tenant, since)]
        rows.sort(key=lambda x: x[1].at, reverse=True)
        log = [fix_json(r) | {"tenant_id": t} for t, r in rows]
        return JSONResponse({"rules": await rules_json(actions), "fixes": log})

    async def put_rule(request: Request) -> Response:
        session = await platform(request)
        body = await body_of(request)
        on, part = body.get("on"), body.get("part")
        if not isinstance(on, bool) or not (part is None or isinstance(part, str)):
            raise KitError(
                "`on` (true or false) and, for a part, `part`", status=400, code="invalid_request"
            )
        await actions.set_switch(session.user_id, request.path_params["rule"], part, on)
        return JSONResponse({"rules": await rules_json(actions)})

    async def screen(request: Request) -> Response:
        session = await need(request, SCREEN_RIGHT)
        device, command = request.path_params["device_id"], request.path_params["command"]
        row = await actions.screen(require_tenant(), session.user_id, device, command, device)
        return JSONResponse(fix_json(row), status_code=202)

    async def reconnect(request: Request) -> Response:
        session = await need(request, BOT_RIGHT)
        row = await actions.reconnect(require_tenant(), session.user_id)
        return JSONResponse(fix_json(row), status_code=202)

    platform_parts = "/api/admin/platform/parts/{part}"
    return [
        Route(f"{platform_parts}/guard", guard, methods=["GET"]),
        Route(f"{platform_parts}/restart", restart, methods=["POST"]),
        Route(f"{platform_parts}/logs", logs, methods=["GET"]),
        Route("/api/admin/platform/fixes", fixes, methods=["GET"]),
        Route("/api/admin/platform/fixes/rules/{rule}", put_rule, methods=["PUT"]),
        Route("/api/admin/fixes/screens/{device_id}/{command}", screen, methods=["POST"]),
        Route("/api/admin/fixes/bot/reconnect", reconnect, methods=["POST"]),
    ]
