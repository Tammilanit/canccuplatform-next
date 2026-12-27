"""Entry point: `python -m lanstage_notify.main` serves on port 8080."""

from __future__ import annotations

import asyncio
import logging
import os
from typing import Any
from urllib.parse import quote

import httpx
import uvicorn
from lanstage_kit import (
    AdminClient,
    Bus,
    ConfigError,
    Event,
    Health,
    IpMode,
    Outbox,
    RightsChecker,
    SecretBox,
    ServiceIdentity,
    SettingsClient,
    TenantResolver,
    ValkeyStreamStore,
    create_logger,
    load_config,
    postgres_check,
    service_key_from_env,
    valkey_check,
)

from . import consumer, delivery, lifecycle, quiet
from .app import create_app
from .crew_test import CrewReader
from .db import Db
from .deps import Deps
from .hub import HubReader
from .now_sources import NowReader
from .push import Pusher
from .webpush import Vapid


def secret_box() -> SecretBox:
    """Seals each event's check-in key (docs/plans/issue-188.md, D5). The kit refuses the compose
    placeholder outside a dev stack."""
    try:
        return SecretBox.from_env()
    except ConfigError as exc:
        raise SystemExit(str(exc)) from exc


class TenantsAudit:
    """Appends to the tenants module's audit log, in the request that made the change."""

    def __init__(self, base_url: str, identity: ServiceIdentity) -> None:
        self.url = base_url.rstrip("/") + "/internal/tenants/audit"
        self.identity = identity
        self.http = httpx.AsyncClient(timeout=5.0)

    async def append(
        self, tenant_id: str, actor_user_id: str, action: str, target: dict[str, str]
    ) -> None:
        body = {
            "tenant_id": tenant_id,
            "module": "notify",
            "actor_user_id": actor_user_id,
            "action": action,
            "target": target,
        }
        response = await self.http.post(
            self.url, json=body, headers=self.identity.headers("tenants")
        )
        response.raise_for_status()


class AgendaReader:
    """`GET /internal/agenda/items` as a module (contracts/agenda.md, Reading)."""

    def __init__(self, base_url: str, identity: ServiceIdentity) -> None:
        self.url = base_url.rstrip("/") + "/internal/agenda/items"
        self.identity = identity
        self.http = httpx.AsyncClient(timeout=5.0)

    async def items(self, tenant_id: str) -> dict[str, Any]:
        response = await self.http.get(
            self.url, params={"tenant_id": tenant_id}, headers=self.identity.headers("agenda")
        )
        response.raise_for_status()
        answer: dict[str, Any] = response.json()
        return answer


class UsersReader:
    """`GET /internal/tenants/users/{user_id}`: the Discord id for a DM, read when it is
    requested. A 404 (an unknown user, or the read not served yet, #150) is None."""

    def __init__(self, base_url: str, identity: ServiceIdentity) -> None:
        self.base = base_url.rstrip("/") + "/internal/tenants/users/"
        self.identity = identity
        self.http = httpx.AsyncClient(timeout=5.0)

    async def discord_id(self, user_id: str) -> str | None:
        response = await self.http.get(
            self.base + quote(user_id, safe=""), headers=self.identity.headers("tenants")
        )
        if response.status_code == 404:
            return None
        response.raise_for_status()
        value = response.json().get("discord_user_id")
        return value if isinstance(value, str) and value else None


async def serve() -> None:
    config = load_config()
    create_logger(config.module)
    missing = [
        n for n in ("LANSTAGE_DATABASE_URL", "LANSTAGE_TENANTS_URL") if not os.environ.get(n)
    ]
    if missing:
        raise SystemExit(f"missing environment variable(s): {', '.join(missing)}")
    try:
        identity = ServiceIdentity(config.module, service_key_from_env())
        # Push needs it; without a valid key the module does not start (plan D3).
        vapid = Vapid.from_env()
    except ConfigError as exc:
        raise SystemExit(str(exc)) from exc
    if vapid.subject is None:
        logging.getLogger("lanstage_notify.main").warning(
            "LANSTAGE_PUBLIC_URL is not set: the VAPID token has no subject, and some push"
            " services (Apple's) refuse pushes without one"
        )
    box = secret_box()
    # The stack logs in as a plain role and migrates as the migration role (0013 item 5).
    db = await Db.connect(
        os.environ["LANSTAGE_DATABASE_URL"],
        migrate_url=os.environ.get("LANSTAGE_MIGRATE_DATABASE_URL") or None,
    )
    streams = ValkeyStreamStore.from_url(config.valkey_url)
    bus = Bus(streams, config.module)
    admin = AdminClient(config.admin_url)
    # Its identity lets it take the bot's acting token (GET /api/notify/me, #1607).
    rights = RightsChecker(admin, service=identity)
    settings = SettingsClient(admin, config.module, service=identity)
    # Admin's own settings hold the event's language, the one module's settings another may read.
    event_settings = SettingsClient(admin, "admin", service=identity)
    own_hosts = ("LANSTAGE_SIGNIN_HOSTNAME", "LANSTAGE_SUPERADMIN_HOSTNAME")
    ip_mode = config.version == "dev" and os.environ.get("LANSTAGE_IP_MODE") == "demo"
    resolver = TenantResolver(
        os.environ["LANSTAGE_TENANTS_URL"],
        platform_hosts=[os.environ[n] for n in own_hosts if os.environ.get(n)],
        ip_mode=IpMode(config.version) if ip_mode else None,
        service=identity,
    )

    async def on_admin(event: Event) -> None:
        await rights.handle_event(event)

    async def on_tenants(event: Event) -> None:
        resolver.handle_event(event)  # a status change (archived) reaches the next request

    bus.subscribe(["admin"], on_admin)
    bus.subscribe(["tenants"], on_tenants)

    async def ping() -> None:
        async with db.platform() as conn:
            await conn.fetchval("SELECT 1")

    health = Health(
        config.module,
        config.version,
        {"postgres": postgres_check(ping), "valkey": valkey_check(streams)},
    )
    audit = TenantsAudit(os.environ["LANSTAGE_TENANTS_URL"], identity)
    agenda_url = os.environ.get("LANSTAGE_AGENDA_URL", "http://agenda:8080")
    d = Deps(
        db=db,
        bus=bus,
        rights=rights,
        settings=settings,
        audit=audit,
        secrets=box,
        tenants=resolver,
        push=Pusher(vapid),
        outbox=Outbox(bus, db),
        agenda=AgendaReader(agenda_url, identity),
        hub=HubReader(
            os.environ["LANSTAGE_TENANTS_URL"],
            agenda_url,
            httpx.AsyncClient(timeout=2.0),
            os.environ.get("LANSTAGE_MOMENTS_URL", "http://moments:8080"),
            os.environ.get("LANSTAGE_TOURNAMENT_URL", "http://tournament:8080"),
        ),
        now_sources=NowReader(
            httpx.AsyncClient(timeout=2.0),
            identity,
            {
                m: os.environ.get(f"LANSTAGE_{m.upper()}_URL", f"http://{m}:8080")
                for m in ("screen", "pizza", "tournament", "games")
            },
        ),
        users=UsersReader(os.environ["LANSTAGE_TENANTS_URL"], identity),
        crew=CrewReader(config.admin_url, identity),
        event_settings=event_settings,
    )

    async def on_event_tenants(event: Event) -> None:
        resolver.handle_event(event)
        await lifecycle.handle(d, event)  # the archive and retention

    async def on_source(event: Event) -> None:
        await consumer.handle(d, event)

    bus.subscribe_tenants(["tenants"], on_event_tenants)

    async def on_settings(event: Event) -> None:
        await settings.handle_event(event)
        await event_settings.handle_event(event)

    bus.subscribe_tenants(["admin"], on_settings)
    bus.subscribe_tenants(consumer.SOURCES, on_source)
    app = create_app(d, health, resolver, identity, dev_tools=config.version == "dev")
    trusted = os.environ.get("LANSTAGE_TRUSTED_PROXIES", "127.0.0.1")
    server = uvicorn.Server(
        uvicorn.Config(
            app,
            host="0.0.0.0",
            port=8080,
            log_config=None,
            proxy_headers=True,
            forwarded_allow_ips=trusted,
        )
    )
    # A restart during quiet hours keeps them: the mirror is in Postgres; this catches changes
    # made while no container ran.
    reread = asyncio.create_task(quiet.refresh_all(d))
    sender = asyncio.create_task(delivery.run(d))
    outbox_sender = asyncio.create_task(d.outbox.run())
    try:
        await server.serve()
    finally:
        reread.cancel()
        sender.cancel()
        outbox_sender.cancel()


def main() -> None:
    asyncio.run(serve())


if __name__ == "__main__":
    main()
