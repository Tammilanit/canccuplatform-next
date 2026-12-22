"""The platform guild's view of the stack (#1303; U16, O6 of the step 10 plan; contracts/admin.md,
The platform guild): `/platform status` there, and Acknowledge and Mute 1 h on a platform alert's
message, for a superadmin only.

A platform incident is the superadmin's, and no event's acting token carries that. So the bot asks
here, with its service identity and the bot-admin key (as for an acting token), naming the Discord
user; admin maps the id to its user and acts only for a superadmin whose Discord account has
two-factor on (the tenants module's flags, as the superadmin sign-in reads them). Anyone else is
403 `superadmin_required` (or `mfa_required`); an unknown Discord id is 404 `no_account`."""

from __future__ import annotations

from typing import Any

from lanstage_kit import KitError, ServiceForbidden
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .acting import _DISCORD_ID, BOT_ADMIN_HEADER, NoAccount
from .alert_api import incident_json, mute_for
from .alert_engine import AlertEngine
from .auth import Auth
from .health import HealthWatch


def _who(value: Any) -> str:
    if not isinstance(value, str) or not _DISCORD_ID.fullmatch(value):
        raise KitError("discord_user_id: a Discord user id", status=400, code="invalid_request")
    return value


def platform_bot_routes(engine: AlertEngine, auth: Auth, watch: HealthWatch) -> list[Route]:
    async def superadmin(request: Request, discord_id: str) -> str:
        """The superadmin's user id, after the bot's two keys."""
        if request.state.service != "bot" or auth.acting is None:
            raise ServiceForbidden("only the bot asks for the platform")
        auth.acting._check_key(request.headers.get(BOT_ADMIN_HEADER))
        account = await auth.acting.store.account(discord_id=discord_id)
        if account is None or account.removed:
            raise NoAccount("no account with that Discord id; sign in once first")
        flags = None
        if auth.platform is not None:
            flags = await auth.platform.superadmins.flags(account.user.id)
        if flags is None or not flags.superadmin:
            raise KitError("not a superadmin", status=403, code="superadmin_required")
        if not flags.mfa_enabled:
            raise KitError("two-factor is off on Discord", status=403, code="mfa_required")
        return account.user.id

    async def status(request: Request) -> Response:
        await superadmin(request, _who(request.query_params.get("discord_user_id")))
        check = watch.latest
        parts = [] if check is None else [{"name": p.key, "status": p.status} for p in check.parts]
        versions = sorted({p.version for p in check.parts if p.version}) if check else []
        found = await engine.store.incidents(None, closed=False, before=None, limit=10)
        return JSONResponse(
            {
                "parts": parts,
                "versions": versions,
                "live_events": len(await engine.others.live()),
                "in_window": await engine.in_window(None),
                "incidents": [incident_json(i) for i in found],
            }
        )

    async def body(request: Request) -> dict[str, Any]:
        try:
            got = await request.json()
        except ValueError:
            got = None
        if not isinstance(got, dict):
            raise KitError("the body is a JSON object", status=400, code="invalid_request")
        return got

    async def ack(request: Request) -> Response:
        given = await body(request)
        user = await superadmin(request, _who(given.get("discord_user_id")))
        inc = await engine.ack(None, request.path_params["id"], user, None)
        return JSONResponse(incident_json(inc))

    async def mute(request: Request) -> Response:
        given = await body(request)
        user = await superadmin(request, _who(given.get("discord_user_id")))

        async def utc(_: str) -> str:
            return "UTC"

        inc = await mute_for(engine, utc, None, request.path_params["id"], "1h", user, None)
        return JSONResponse(incident_json(inc))

    return [
        Route("/internal/admin/platform/status", status, methods=["GET"]),
        Route("/internal/admin/platform/incidents/{id}/ack", ack, methods=["POST"]),
        Route("/internal/admin/platform/incidents/{id}/mute", mute, methods=["POST"]),
    ]
