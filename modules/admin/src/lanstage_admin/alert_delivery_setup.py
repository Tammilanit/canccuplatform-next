"""The delivery parts of the alert engine as main.py builds them (#1303): the deliveries and the
event's webhook in Postgres, the secrets key that seals it, the platform's webhook from
`LANSTAGE_PLATFORM_ALERT_WEBHOOK`, the links "Open in admin" points at, and the bot
(`LANSTAGE_BOT_URL`) that names the alert channel and role on Alert settings."""

from __future__ import annotations

import logging
import os
from collections.abc import Awaitable, Callable, Mapping
from datetime import UTC, datetime
from urllib.parse import urlsplit

import asyncpg
import httpx
from lanstage_kit import ConfigError, TenantResolver
from lanstage_kit.secrets import SecretBox

from .alert_delivery_db import PgDeliveryStore, PgWebhookStore
from .alert_engine import AlertEngine
from .alert_store import Scope
from .alert_webhook import Fallback
from .alert_webhook_store import Webhooks
from .alert_where import bot_purposes

log = logging.getLogger("lanstage.admin")


def secrets_box(env: Mapping[str, str]) -> SecretBox | None:
    if not env.get("LANSTAGE_SECRETS_KEY"):
        log.warning("LANSTAGE_SECRETS_KEY is not set: no event can keep an alert webhook")
        return None
    try:
        return SecretBox.from_env(env)
    except ConfigError as exc:
        raise SystemExit(f"LANSTAGE_SECRETS_KEY: {exc}") from exc


def links(
    public: str | None, superadmin: str | None, resolver: TenantResolver
) -> Callable[[Scope, str], Awaitable[str | None]]:
    """`link_of(scope, incident)`: the incident's page, on its event's hostname or on the
    superadmin hostname; None where neither is known."""
    scheme = urlsplit(public).scheme if public else "https"

    async def link_of(scope: Scope, incident_id: str) -> str | None:
        if scope is None:
            if not superadmin:
                return None
            return f"https://{superadmin}/admin/stack/incidents/{incident_id}"
        ctx = await resolver.by_id(scope)
        host = None if ctx is None else ctx.get("primary_hostname")
        if host:
            return f"{scheme}://{host}/admin/health-view/incidents/{incident_id}"
        return f"{public}/admin/health-view/incidents/{incident_id}" if public else None

    return link_of


def give_delivery(
    engine: AlertEngine,
    pool: asyncpg.Pool,
    resolver: TenantResolver,
    public: str | None,
    env: Mapping[str, str] | None = None,
) -> None:
    source = os.environ if env is None else env
    engine.deliveries = PgDeliveryStore(pool)
    engine.webhooks = Webhooks(
        PgWebhookStore(pool),
        secrets_box(source),
        source.get("LANSTAGE_PLATFORM_ALERT_WEBHOOK", "").strip() or None,
    )
    bot = source.get("LANSTAGE_BOT_URL", "").strip() or "http://bot:8080"
    engine.bot_purposes = bot_purposes(bot, httpx.AsyncClient(timeout=5.0))
    superadmin = source.get("LANSTAGE_SUPERADMIN_HOSTNAME") or None
    engine.fallback = Fallback(
        engine.deliveries,
        engine.store.incident,
        engine.webhooks.url_of,
        links(public, superadmin, resolver),
        httpx.AsyncClient(timeout=10.0),
        lambda: datetime.now(UTC),
        lambda user_id: pool.fetchval("SELECT discord_id FROM admin_users WHERE id = $1", user_id),
    )
