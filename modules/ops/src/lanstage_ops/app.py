"""The sidecar's API (contracts/ops.md): admin's service identity only, three verbs on a part.
Lines are redacted here, before they leave the sidecar (D12, D13)."""

from __future__ import annotations

import re
from typing import Any

from lanstage_kit import (
    CheckResult,
    Health,
    KitError,
    ServiceForbidden,
    ServiceIdentity,
    redact_line,
)
from lanstage_kit.starlette import install, install_service_identity
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.routing import Route

from .docker import MAX_LINES, DockerApi

CALLERS = frozenset({"admin"})
_NANOS = re.compile(r"(\.\d{6})\d*")


class InvalidRequest(KitError):
    status = 400
    code = "invalid_request"


def _started(value: Any) -> str | None:
    """Docker's nanosecond stamp, to microseconds (what a Python or JS client parses)."""
    if not isinstance(value, str) or value.startswith("0001-"):
        return None
    return _NANOS.sub(r"\1", value)


def view(part: str, found: dict[str, Any]) -> dict[str, Any]:
    state = found.get("State") or {}
    return {
        "part": part,
        "state": state.get("Status"),
        "health": (state.get("Health") or {}).get("Status"),
        "started_at": _started(state.get("StartedAt")),
        "restart_count": found.get("RestartCount", 0),
    }


def _caller(request: Request) -> None:
    if request.state.service not in CALLERS:
        raise ServiceForbidden(f"module {request.state.service} may not call ops")


def create_app(docker: DockerApi, identity: ServiceIdentity, *, version: str) -> Starlette:
    async def inspect(request: Request) -> JSONResponse:
        _caller(request)
        part = request.path_params["part"]
        return JSONResponse(view(part, await docker.inspect(part)))

    async def restart(request: Request) -> JSONResponse:
        _caller(request)
        part = request.path_params["part"]
        return JSONResponse(view(part, await docker.restart(part)))

    async def logs(request: Request) -> JSONResponse:
        _caller(request)
        part = request.path_params["part"]
        raw = request.query_params.get("lines", str(MAX_LINES))
        if not raw.isdigit() or not 1 <= int(raw) <= MAX_LINES:
            raise InvalidRequest(f"lines is 1 to {MAX_LINES}")
        lines = await docker.logs(part, int(raw))
        shown = [{"at": line.at, "text": redact_line(line.text)} for line in lines]
        return JSONResponse({"part": part, "lines": shown})

    async def docker_check() -> CheckResult:
        await docker.ping()
        return {"status": "ok"}

    app = Starlette(
        routes=[
            Route("/internal/ops/parts/{part}", inspect, methods=["GET"]),
            Route("/internal/ops/parts/{part}/restart", restart, methods=["POST"]),
            Route("/internal/ops/parts/{part}/logs", logs, methods=["GET"]),
        ]
    )
    install(app, Health("ops", version, {"docker": docker_check}))
    install_service_identity(app, identity)
    return app
