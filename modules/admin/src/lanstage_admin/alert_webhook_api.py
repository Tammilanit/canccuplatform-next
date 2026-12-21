"""The event's alert webhook and the bot's claims (#1303; D6, E1 of the step 10 plan;
contracts/admin.md, Delivery).

The webhook is a Discord webhook URL, a write-only secret on pizza's reader-key pattern: sealed
with the kit's secrets for the event, only its last four characters shown, who set it and when;
set, replaced and revoked audited, never in a reply, a log or an event. Only Discord's own webhook
addresses are taken: admin posts to it, so it must never reach another host.

The bot claims a delivery before it posts or edits, and gives back one Discord refuses for good;
only the bot's service identity may (`/internal/admin/alerts/deliveries/…`)."""

from __future__ import annotations

from lanstage_kit import KitError, ServiceForbidden, is_tenant_id, require_tenant
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .alert_api import Need, _body, bad
from .alert_engine import AlertEngine
from .alert_store import Scope
from .alert_webhook_store import WEBHOOK, Kept, aad, status

READ, WRITE = "admin.health.read", "admin.integrations.write"


def check_url(url: object) -> str:
    if not isinstance(url, str) or not WEBHOOK.fullmatch(url.strip()):
        raise bad("url: a Discord webhook address (https://discord.com/api/webhooks/…)")
    return url.strip()


async def set_webhook(engine: AlertEngine, tenant: str, user: str, url: object) -> Kept:
    """Seal and keep the event's webhook, audited first (the API and the Alert settings page)."""
    url = check_url(url)
    if engine.webhooks.box is None:
        raise KitError("no secrets key on this stack", status=503, code="secrets_unavailable")
    was = await engine.webhooks.store.get(tenant)
    kept = Kept(engine.webhooks.box.seal(url, aad(tenant)), url[-4:], user, engine.clock())
    changes = {"last4": {"old": was.last4 if was else None, "new": kept.last4}}
    await engine.audited_change(tenant, user, "admin.alert_webhook.set", "", changes)
    await engine.webhooks.store.put(tenant, kept)
    return kept


async def revoke_webhook(engine: AlertEngine, tenant: str, user: str) -> None:
    was = await engine.webhooks.store.get(tenant)
    if was is not None:
        changes = {"last4": {"old": was.last4, "new": None}}
        await engine.audited_change(tenant, user, "admin.alert_webhook.revoked", "", changes)
        await engine.webhooks.store.clear(tenant)


def webhook_routes(engine: AlertEngine, need: Need) -> list[Route]:
    """Read `engine.webhooks` on each call: main.py sets it once the secrets key is read."""

    async def read(request: Request) -> Response:
        await need(request, READ)
        return JSONResponse(status(await engine.webhooks.store.get(require_tenant())))

    async def put(request: Request) -> Response:
        session = await need(request, WRITE)
        url = (await _body(request)).get("url")
        kept = await set_webhook(engine, require_tenant(), session.user_id, url)
        return JSONResponse(status(kept))

    async def revoke(request: Request) -> Response:
        session = await need(request, WRITE)
        await revoke_webhook(engine, require_tenant(), session.user_id)
        return Response(status_code=204)

    return [
        Route("/api/admin/alerts/webhook", read, methods=["GET"]),
        Route("/api/admin/alerts/webhook", put, methods=["PUT"]),
        Route("/api/admin/alerts/webhook", revoke, methods=["DELETE"]),
    ]


def _bot_scope(request: Request) -> Scope:
    if request.state.service != "bot":
        raise ServiceForbidden("only the bot claims deliveries")
    tenant = request.query_params.get("tenant_id")
    if tenant is None:
        return None
    if not is_tenant_id(tenant):
        raise bad("tenant_id: a tenant id")
    return tenant


def delivery_routes(engine: AlertEngine) -> list[Route]:
    async def claim(request: Request) -> Response:
        scope = _bot_scope(request)
        taken = await engine.deliveries.claim(scope, request.path_params["event_id"])
        # One admin does not hold is the bot's to carry: no webhook will.
        return JSONResponse({"claimed": taken is not False})

    async def release(request: Request) -> Response:
        scope = _bot_scope(request)
        await engine.deliveries.release(scope, request.path_params["event_id"], engine.clock())
        return Response(status_code=204)

    base = "/internal/admin/alerts/deliveries/{event_id}"
    return [
        Route(f"{base}/claim", claim, methods=["POST"]),
        Route(f"{base}/release", release, methods=["POST"]),
    ]
