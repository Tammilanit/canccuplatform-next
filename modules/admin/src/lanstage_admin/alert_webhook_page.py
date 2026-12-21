"""Health's Alert settings, "Where alerts go" (#1303; D6 of the step 10 plan; contracts/admin.md,
Alert delivery): the bot posts in the event's alerts channel (the bot's Discord page), and the
webhook is the fallback when it cannot. The webhook is a write-only secret: the page shows only
its last four characters, who set it and when; a password field replaces it. A plain form post,
so it works without the page's script; the API is `/api/admin/alerts/webhook`."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from lanstage_kit import KitError, require_tenant
from lanstage_kit.ui import esc, notice
from starlette.requests import Request
from starlette.responses import RedirectResponse, Response
from starlette.routing import Route

from .alert_api import Need
from .alert_engine import AlertEngine
from .alert_views import HEALTH, post
from .alert_webhook_api import WRITE, revoke_webhook, set_webhook

HREF = f"{HEALTH}/alerts/webhook"
"""The form's address; the routes are under the prefix Caddy strips."""
SAID = {
    "saved": ("ok", "Webhook saved.", "Alerts the bot cannot post go there."),
    "removed": ("ok", "Webhook removed.", "Alerts the bot cannot post are not delivered."),
    "bad": (
        "warn",
        "That is not a Discord webhook address.",
        "Copy it from the channel's "
        "Integrations → Webhooks in Discord: https://discord.com/api/webhooks/…",
    ),
    "nokey": ("warn", "This stack cannot keep secrets yet.", "Ask the platform's operator."),
}


def webhook_section(kept: Mapping[str, Any], can_write: bool, said: str) -> str:
    """`kept` is the API's answer (set, last4, set_by, set_at); `said` the last save's outcome."""
    if kept["set"]:
        at = f"set {kept['set_at'][:10]}" if kept["set_at"] else ""
        state = (
            f'<p class="lanstage-field__hint">Set: ends in <span class="lanstage-num">'
            f"…{esc(kept['last4'])}</span>{f' · {esc(at)}' if at else ''}</p>"
        )
    else:
        state = (
            '<p class="lanstage-field__hint">Not set: when the bot cannot post, alerts wait.</p>'
        )
    form = ""
    if can_write:
        word = "Replace" if kept["set"] else "Save"
        form = (
            f'<form method="post" action="{HREF}" class="lanstage-field">'
            '<label class="lanstage-label" for="lanstage-alert-webhook">Webhook address</label>'
            '<input class="lanstage-input" type=password id="lanstage-alert-webhook" name=url '
            "autocomplete=off spellcheck=false required "
            'placeholder="https://discord.com/api/webhooks/…">'
            '<div class="lanstage-card__foot"><button class="lanstage-button '
            f'lanstage-button--secondary lanstage-button--sm" type=submit>{word}</button></div>'
            "</form>"
        )
        if kept["set"]:
            form += post(f"{HREF}/remove", "Remove")
    kind, title, text = SAID.get(said, ("", "", ""))
    shown = notice(kind, title, text) if kind else ""
    return (
        '<section class="lanstage-form-section" id="webhook"><h2 class="lanstage-card__title">'
        'Where alerts go</h2><p class="lanstage-card__desc">The bot posts them in the alerts '
        "channel you pick on the Discord page. If it cannot, this Discord webhook carries them; "
        f"without one they wait and are tried every 5 min.</p>{shown}{state}{form}</section>"
    )


def webhook_page_routes(engine: AlertEngine, need: Need) -> list[Route]:
    async def save(request: Request) -> Response:
        session = await need(request, WRITE)
        url = (await request.form()).get("url")
        said = "saved"
        try:
            await set_webhook(engine, require_tenant(), session.user_id, url)
        except KitError as exc:
            if exc.status == 400:
                said = "bad"
            elif exc.code == "secrets_unavailable":
                said = "nokey"
            else:
                raise
        return RedirectResponse(f"{HEALTH}/alerts?webhook={said}#webhook", status_code=303)

    async def remove(request: Request) -> Response:
        session = await need(request, WRITE)
        await revoke_webhook(engine, require_tenant(), session.user_id)
        return RedirectResponse(f"{HEALTH}/alerts?webhook=removed#webhook", status_code=303)

    return [
        Route("/health-view/alerts/webhook", save, methods=["POST"]),
        Route("/health-view/alerts/webhook/remove", remove, methods=["POST"]),
    ]
