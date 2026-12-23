"""Notifications switched off for an event (#745; contracts/notify.md, Feature flags): its pages
say it is not at this event, nothing is sent, and its data stays for when it is on again.

The event's front door, the check-in and Play are served here too but belong to the hub, not to
Notifications, so they are left alone; the people's own API (subscriptions, follows, the inbox,
`/me`) keeps answering, so a person can still read, export or delete what is theirs."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from lanstage_kit import KitError, TenantsUnavailable, ui
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from .deps import Deps
from .web import event_of, page

FLAG = "notify.enabled"
BOT = "bot.enabled"
"""The Discord bot switched off sends no DM (contracts/bot.md, Feature flags): none is asked."""
TITLE = "Notifications is not at this event"
TEXT = "The organisers have switched Notifications off for this event. Subscriptions are kept."
# What sends by hand: refused with 409 `module_off`, as a page would say it.
SENDS = ("/api/notify/test/crew",)


def is_on(flags: Mapping[str, Any], flag: str = FLAG) -> bool:
    """A flag never saved is on (contracts/flags.yaml)."""
    return flags.get(flag, True) is not False


async def flags_for(d: Deps, tenant: str) -> Mapping[str, Any]:
    """For the consumer and the sender, which have no request. While tenants does not answer, no
    flag is read and every part counts as on, as the kit's menu does: a short outage must not
    drop people's pushes."""
    try:
        ctx = await d.tenants.by_id(tenant)
    except TenantsUnavailable:
        return {}
    return {} if ctx is None else ctx["flags"]


class ModuleOff:
    """Innermost after tenancy (app.py), so the event is known and nothing of the part runs."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        ctx = scope.get("state", {}).get("tenant") if scope["type"] == "http" else None
        if ctx is None or is_on(ctx["flags"]):
            await self.app(scope, receive, send)
            return
        path: str = scope["path"]
        if path.startswith("/admin/"):
            request = Request(scope, receive)
            request.state.notify_event = await event_of(request)
            view = ui.empty_state("bell", TITLE, TEXT)
            await page(request, TITLE, view, status=404, plain=True)(scope, receive, send)
        elif path in SENDS:
            exc = KitError(
                "notifications are switched off at this event", status=409, code="module_off"
            )
            await JSONResponse(exc.to_body(), status_code=409)(scope, receive, send)
        else:
            await self.app(scope, receive, send)
