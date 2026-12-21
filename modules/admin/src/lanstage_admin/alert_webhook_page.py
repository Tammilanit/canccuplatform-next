"""Health's Alert settings, "Where alerts go" (#1303; D6 of the step 10 plan; contracts/admin.md,
Alert delivery; plan-alert-settings): the bot posts in the event's alerts channel and mentions its
role on Down, both picked on the bot's Discord page and named here as the bot says
(alert_where.py), and the webhook is the fallback when it cannot. The webhook is a write-only
secret: the page shows only its last four characters, who set it and when; a password field
replaces it. A plain form post, so it works without the page's script; the API is
`/api/admin/alerts/webhook`."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime
from typing import Any

from lanstage_kit import KitError, require_tenant
from lanstage_kit.ui import esc, notice
from starlette.requests import Request
from starlette.responses import RedirectResponse, Response
from starlette.routing import Route

from .alert_api import Need
from .alert_engine import AlertEngine
from .alert_views import HEALTH
from .alert_webhook_api import WRITE, revoke_webhook, set_webhook
from .alert_where import Targets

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


DISCORD_PAGE = "/bot/channels"
"""The bot's Channels tab, where the alerts channel and the role are picked (D4)."""


def _targets(targets: Targets | None) -> str:
    """The channel and the role as the bot names them, or where to pick them."""
    change = f'<a href="{DISCORD_PAGE}">Change on the Discord page &rsaquo;</a>'
    if targets is None:
        return (
            "<dt>Discord</dt><dd>Picked on the Discord page: the alerts channel, and the role "
            f'Down alerts mention.<p class="lanstage-field__hint"><a href="{DISCORD_PAGE}">'
            "Open the Discord page &rsaquo;</a></p></dd>"
        )
    channel = f"#{esc(targets.channel)}" if targets.channel else "None picked: nothing is posted"
    role = f"@{esc(targets.role)}" if targets.role else "No role: Down alerts mention nobody"
    return (
        f"<dt>Discord channel</dt><dd>{channel}"
        f'<p class="lanstage-field__hint">From the bot\'s binding · {change}</p></dd>'
        f"<dt>Mention on Down</dt><dd>{role}"
        '<p class="lanstage-field__hint">A role the crew already manages</p></dd>'
    )


def _day(iso: str | None) -> str:
    if not iso:
        return ""
    at = datetime.fromisoformat(iso)
    return f"{at.day} {at:%b}"


def _button(label: str, form: str, cls: str) -> str:
    return (
        f'<button class="lanstage-button lanstage-button--{cls} lanstage-button--sm" '
        f'type=submit form="{form}">{label}</button>'
    )


def webhook_section(
    kept: Mapping[str, Any],
    can_write: bool,
    said: str,
    targets: Targets | None = None,
    set_by: str | None = None,
) -> str:
    """`kept` is the API's answer (set, last4, set_by, set_at); `said` the last save's outcome;
    `targets` what the bot names the channel and the role (None: it did not say); `set_by` the
    name of who set the webhook."""
    if kept["set"]:
        day = _day(kept["set_at"])
        said_by = f"Set by {set_by}{f', {day}' if day else ''}" if set_by else f"Set on {day}"
        state = (
            '<span class="lanstage-badge lanstage-badge--ok">Set</span> ends in '
            f'<span class="lanstage-num">…{esc(kept["last4"])}</span>'
            + (f'<p class="lanstage-field__hint">{esc(said_by)}</p>' if set_by or day else "")
        )
    else:
        state = "Not set: when the bot cannot post, alerts wait."
    form = ""
    if can_write:
        # One row of buttons (the frame's Replace and Revoke): each submits its own form by id.
        word = "Replace" if kept["set"] else "Save"
        remove = (
            f'<form method="post" action="{HREF}/remove" id="lanstage-webhook-remove"></form>'
            if kept["set"]
            else ""
        )
        buttons = _button(word, "lanstage-webhook-form", "secondary") + (
            _button("Remove", "lanstage-webhook-remove", "danger-ghost") if kept["set"] else ""
        )
        form = (
            f'<form method="post" action="{HREF}" id="lanstage-webhook-form" '
            'class="lanstage-field">'
            '<label class="lanstage-label" for="lanstage-alert-webhook">'
            f"{'A new webhook address' if kept['set'] else 'Webhook address'}</label>"
            '<input class="lanstage-input" type=password id="lanstage-alert-webhook" name=url '
            "autocomplete=off spellcheck=false required "
            'placeholder="https://discord.com/api/webhooks/…"></form>'
            f'{remove}<div class="lanstage-cluster">{buttons}</div>'
        )
    kind, title, text = SAID.get(said, ("", "", ""))
    shown = notice(kind, title, text) if kind else ""
    return (
        '<section class="lanstage-form-section" id="webhook"><h2 class="lanstage-card__title">'
        'Where alerts go</h2><p class="lanstage-card__desc">Down alerts mention the role; '
        f'everything else only posts.</p>{shown}<dl class="lanstage-dl">{_targets(targets)}'
        f"<dt>Fallback webhook</dt><dd>{state}{form}"
        '<p class="lanstage-field__hint">Only when the bot cannot post: it is down, or Discord '
        "refuses it. Without one, alerts wait and are tried every 5 min.</p></dd></dl></section>"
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
