"""Entry point: wires Postgres, Valkey and the kit, then serves on port 8080."""

from __future__ import annotations

import asyncio
import logging
import os
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlsplit

import httpx
import uvicorn
from lanstage_kit import (
    AdminClient,
    Bus,
    ConfigError,
    Event,
    Health,
    IpMode,
    RightsChecker,
    ServiceIdentity,
    Subscription,
    TenantResolver,
    ValkeyStreamStore,
    bot_admin_key_from_env,
    create_logger,
    load_config,
    postgres_check,
    service_key_from_env,
    tenant_scope,
    valkey_check,
)
from lanstage_kit.access import tailscale_cidrs

from . import alert_lease
from .acting import Acting
from .acting_db import PgActingStore
from .alert_clients import OtherParts, TenantsAudit
from .alert_db import PgAlertStore
from .alert_delivery_setup import give_delivery
from .alert_engine import RETENTION, AlertEngine
from .alert_facts import on_event
from .app import create_app
from .auth import Auth
from .auth_db import PgAuthStore
from .auth_routes import CALLBACK_PATH
from .db import PgStore
from .declarations import load_declarations
from .dev_sign_in import DevSignIn
from .dev_sign_in_db import PgDevStore
from .discord import Discord
from .event_owners import ScreenApi, TenantsApi, ThemingApi
from .fix_actions import FixActions
from .fix_clients import FixClients
from .fix_db import PgFixStore
from .fix_engine import FixEngine
from .forget import Forget, every_event
from .health import HealthWatch
from .look_db import PgLookStore
from .parts_api import PARTS, WAIT_S, PartsApi
from .platform_sign_in import Platform, TenantsSuperadmins
from .profile import make_validator
from .service import Service
from .urls import normalize_public_url

log = logging.getLogger("lanstage.admin")


def parse_targets(raw: str) -> dict[str, str]:
    """`hello=http://hello:8080/health,...` -> {module: url}."""
    pairs = (item.split("=", 1) for item in raw.split(",") if item.strip())
    return {name.strip(): url.strip() for name, url in pairs}


def public_url() -> str | None:
    """LANSTAGE_PUBLIC_URL: where browsers reach the platform; every absolute URL comes from it."""
    raw = os.environ.get("LANSTAGE_PUBLIC_URL", "").strip()
    if not raw:
        return None
    try:
        normal = normalize_public_url(raw)
    except ValueError as exc:
        raise SystemExit(f"LANSTAGE_PUBLIC_URL {raw!r}: {exc}") from exc
    parts = urlsplit(normal)
    # Caddy reads the raw value and compares it exactly with "https://" + the request's host,
    # which has no port (deploy/Caddyfile, `@to-https`): any other spelling, a port or a path
    # silently turns that redirect off. A plain http URL has no redirect to lose.
    edge = f"https://{parts.netloc.rsplit(':', 1)[0] if parts.port else parts.netloc}"
    if parts.scheme == "https" and raw != edge:
        logging.getLogger("lanstage.admin").warning(
            "LANSTAGE_PUBLIC_URL %r is not written as %r: Caddy's redirect from plain http to"
            " https needs that exact form",
            raw,
            edge,
        )
    return normal


def discord(public: str | None) -> Discord | None:
    client_id = os.environ.get("LANSTAGE_DISCORD_CLIENT_ID", "").strip()
    secret = os.environ.get("LANSTAGE_DISCORD_CLIENT_SECRET", "").strip()
    if client_id and secret and public:
        return Discord(client_id, secret, f"{public}{CALLBACK_PATH}")
    logging.getLogger("lanstage.admin").warning(
        "Discord sign-in is off: it needs LANSTAGE_DISCORD_CLIENT_ID, "
        "LANSTAGE_DISCORD_CLIENT_SECRET"
        " and LANSTAGE_PUBLIC_URL"
    )
    return None


def platform(identity: ServiceIdentity) -> Platform | None:
    """The superadmin hostname's sign-in (#1301): the same Discord application, with the
    hostname's own redirect URI (`https://<superadmin hostname>/admin/sign-in/callback`, registered
    with Discord beside the public one). Without LANSTAGE_SUPERADMIN_HOSTNAME, no platform
    sign-in."""
    host = os.environ.get("LANSTAGE_SUPERADMIN_HOSTNAME", "").strip()
    if not host:
        return None
    client_id = os.environ.get("LANSTAGE_DISCORD_CLIENT_ID", "").strip()
    secret = os.environ.get("LANSTAGE_DISCORD_CLIENT_SECRET", "").strip()
    superadmins = TenantsSuperadmins(tenants_url(), identity, httpx.AsyncClient(timeout=5.0))
    made = Platform(host, None, superadmins, tailscale_cidrs())
    if client_id and secret:
        made.discord = Discord(client_id, secret, f"{made.origin}{CALLBACK_PATH}")
    return made


def tenants_url() -> str:
    url = os.environ.get("LANSTAGE_TENANTS_URL", "").strip()
    if not url:
        raise SystemExit("missing environment variable(s): LANSTAGE_TENANTS_URL")
    return url


def screen_api(identity: ServiceIdentity) -> ScreenApi | None:
    """Screen's zone list for the home (#782); without LANSTAGE_SCREEN_URL the home says that the
    screens did not answer."""
    url = os.environ.get("LANSTAGE_SCREEN_URL", "").strip()
    return ScreenApi(url, httpx.AsyncClient(timeout=5.0), identity) if url else None


def theming_api() -> ThemingApi | None:
    """The event's theme for the Event page's Look (#1522); without LANSTAGE_THEMING_URL the Look
    says the theme did not answer."""
    url = os.environ.get("LANSTAGE_THEMING_URL", "").strip()
    return ThemingApi(url, httpx.AsyncClient(timeout=5.0)) if url else None


def parts_api(identity: ServiceIdentity) -> PartsApi:
    """The parts the control center and the crew desk read (#744), each at
    `LANSTAGE_<PART>_URL`; a part without one reads as not answering, and its tile says so."""
    urls = {p: os.environ.get(f"LANSTAGE_{p.upper()}_URL", "").strip() for p in PARTS}
    return PartsApi(urls, httpx.AsyncClient(timeout=WAIT_S), identity)


def tenant_resolver(version: str, identity: ServiceIdentity) -> TenantResolver:
    """Hostname -> tenant through the tenants module (contracts/tenants.md, Resolving the tenant).

    The platform's own hostnames are never a tenant. IP mode follows the tenants module's switch
    (LANSTAGE_IP_MODE=demo, only while the version is dev).
    """
    url = tenants_url()
    own = ("LANSTAGE_SIGNIN_HOSTNAME", "LANSTAGE_SUPERADMIN_HOSTNAME")
    demo = version == "dev" and os.environ.get("LANSTAGE_IP_MODE") == "demo"
    return TenantResolver(
        url,
        platform_hosts=[os.environ[n] for n in own if os.environ.get(n)],
        ip_mode=IpMode(version) if demo else None,
        http=httpx.AsyncClient(timeout=5.0),
        service=identity,
    )


def alert_engine(
    store: PgStore, bus: Bus, identity: ServiceIdentity, screens: ScreenApi | None
) -> tuple[AlertEngine, list[Subscription]]:
    """The alert engine and its event sources (#1302): the screens' and the bot's events on
    every event's stream become facts in Postgres, read back by whichever container holds the
    engine's lease."""
    http = httpx.AsyncClient(timeout=5.0)
    agenda = os.environ.get("LANSTAGE_AGENDA_URL", "http://agenda:8080")
    others = OtherParts(tenants_url(), agenda, identity, http, lambda: datetime.now(UTC))
    alert_store = PgAlertStore(store.pool)

    async def settings(tenant: str) -> dict[str, object]:
        with tenant_scope(tenant):
            return (await store.get_settings("admin"))[1]

    engine = AlertEngine(
        alert_store,
        bus,
        others,
        settings,
        TenantsAudit(tenants_url(), identity, http),
        lambda: datetime.now(UTC),
    )

    async def zone_names(tenant: str) -> dict[str, str]:
        found = await screens.zones(tenant) if screens else None
        return dict(found or [])

    async def facts(event: Event) -> None:
        await on_event(event, alert_store, zone_names)

    return engine, [bus.subscribe_tenants(["screen", "bot"], facts)]


def fix_engine(store: PgStore, alerts: AlertEngine, identity: ServiceIdentity) -> FixEngine:
    """The fixes (#1304): the auto-fix rules under the alert engine's lease, and the typed
    actions, through the ops sidecar (LANSTAGE_OPS_URL; without it no part is restarted or read)
    and the modules admin acts on."""
    env = os.environ.get
    urls = {
        "ops": env("LANSTAGE_OPS_URL", "").strip(),
        "screen": env("LANSTAGE_SCREEN_URL", "").strip(),
        "bot": env("LANSTAGE_BOT_URL", "http://bot:8080"),
        "moments": env("LANSTAGE_MOMENTS_URL", "http://moments:8080"),
        "tournament": env("LANSTAGE_TOURNAMENT_URL", "http://tournament:8080"),
    }
    clients = FixClients(urls, identity, httpx.AsyncClient(timeout=5.0))
    fixes = FixEngine(PgFixStore(store.pool), alerts, clients, lambda: datetime.now(UTC))
    alerts.extra = fixes.facts
    return fixes


async def sweep(alerts: AlertEngine, fixes: FixEngine) -> int:
    """The platform's history past its retention (D8): incidents, and the fixes beside them."""
    before = alerts.clock() - RETENTION
    return await alerts.sweep() + await fixes.store.sweep_platform(before)


class FixRounds:
    """The fixes' rounds, in a task of their own and one at a time. A restart takes up to 40 s
    (fix_clients.RESTART_TIMEOUT_S) and parts restart one after another: inside the lease round
    that would stall the alert ticks and let the 30 s lease run out (alert_lease). A round still
    running when the lease moves on finishes; the next holder's tries count its `running` rows,
    so the cooldown keeps them from trying the same subject again."""

    def __init__(self) -> None:
        self.task: asyncio.Task[None] | None = None

    def start(self, fixes: FixEngine) -> None:
        if self.task is None or self.task.done():
            self.task = asyncio.create_task(self._round(fixes))

    @staticmethod
    async def _round(fixes: FixEngine) -> None:
        try:
            await fixes.tick()
        except Exception:
            log.exception("fixes round failed")

    async def stop(self) -> None:
        if self.task is not None:
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)


async def lease_round(
    alerts: AlertEngine, fixes: FixEngine, watch: HealthWatch, rounds: FixRounds
) -> None:
    """One round of the one engine: the alerts, then a fixes round on the facts it just kept,
    unless the last one still runs. The fixes' trouble never holds the alerts' storage read or
    sweep."""
    await alerts.tick(watch.latest)
    rounds.start(fixes)


async def serve() -> None:
    config = load_config()
    create_logger(config.module)
    database_url = os.environ.get("LANSTAGE_DATABASE_URL")
    if not database_url:
        raise SystemExit("missing environment variable(s): LANSTAGE_DATABASE_URL")
    public = public_url()
    try:
        identity = ServiceIdentity(config.module, service_key_from_env())
        bot_admin_key = bot_admin_key_from_env()
    except ConfigError as exc:
        raise SystemExit(str(exc)) from exc
    if bot_admin_key is None:
        log.warning("LANSTAGE_BOT_ADMIN_KEY is not set: commands in Discord cannot act for anyone")
    resolver = tenant_resolver(config.version, identity)
    # The stack logs in as a plain role and migrates as the migration role (0013 item 5).
    store = await PgStore.connect(
        database_url, migrate_url=os.environ.get("LANSTAGE_MIGRATE_DATABASE_URL") or None
    )
    streams = ValkeyStreamStore.from_url(config.valkey_url)
    bus = Bus(streams, config.module)
    rights = RightsChecker(AdminClient(config.admin_url))
    # The dev sign-in's grants count only on a dev server (dev_sign_in.py, #1035).
    dev_store = PgDevStore(store.pool) if config.version == "dev" else None
    auth = Auth(
        PgAuthStore(store.pool),
        bus,
        public,
        discord(public),
        on_session_end=rights.forget_session,
        acting=Acting(PgActingStore(store.pool), bot_admin_key, lambda: datetime.now(UTC)),
        dev=dev_store,
        platform=platform(identity),
        looks=PgLookStore(store.pool),
    )
    await auth.issue_first_run_code()
    contracts = Path(os.environ.get("LANSTAGE_CONTRACTS_DIR", "/repo/contracts"))
    service = Service(
        store=store,
        bus=bus,
        validator=make_validator(contracts / "profile.schema.json"),
        files_root=Path(os.environ.get("LANSTAGE_FILES_ROOT", "/files")),
        declarations=load_declarations(
            Path(os.environ.get("LANSTAGE_DECLARATIONS_DIR", "declarations"))
        ),
        demo_dir=Path(os.environ.get("LANSTAGE_DEMO_EVENT_DIR", "/repo/events/demo")),
    )
    health = Health(
        config.module,
        config.version,
        {
            "postgres": postgres_check(store.ping),
            "valkey": valkey_check(streams),
        },
    )
    # Admin checks its own pages through the kit like any module, so CI's session stub
    # (deploy/compose.ci.yml) can stand in for it; its own role changes and ended sessions
    # drop the cache at once.
    watch = HealthWatch(health, parse_targets(os.environ.get("LANSTAGE_HEALTH_TARGETS", "")))
    alerts, alert_subscriptions = alert_engine(store, bus, identity, screen_api(identity))
    give_delivery(alerts, store.pool, resolver, public)
    fixes = fix_engine(store, alerts, identity)
    app = create_app(
        service,
        watch,
        rights.check,
        auth,
        resolver,
        rights.handle_event,
        identity=identity,
        viewer=rights.session,
        tenants_api=TenantsApi(tenants_url(), httpx.AsyncClient(timeout=5.0)),
        theming_api=theming_api(),
        parts_api=parts_api(identity),
        dev=None
        if dev_store is None
        else DevSignIn(auth, dev_store, config.version, tailscale_cidrs()),
        alerts=alerts,
        fixes=FixActions(fixes, lambda: watch.latest),
    )

    async def drop_cached_tenants(event: Event) -> None:
        resolver.handle_event(event)

    forget = Forget(
        store.pool,
        alerts.store,
        fixes.store,
        auth,
        rights.forget_user,
        service.files_root,
        every_event(tenants_url(), identity, httpx.AsyncClient(timeout=5.0)),
    )

    # A changed or removed hostname stops resolving at once, not after the 30 s cache.
    async def on_platform_tenants(event: Event) -> None:
        resolver.handle_event(event)
        await forget.on_tenants_event(event)

    subscriptions = [
        bus.subscribe(["tenants"], on_platform_tenants),
        bus.subscribe_tenants(["tenants"], drop_cached_tenants),
        *alert_subscriptions,
    ]
    server = uvicorn.Server(uvicorn.Config(app, host="0.0.0.0", port=8080, log_config=None))
    watching = asyncio.create_task(watch.run())
    # One engine at a time (E15): every container tries for the lease each round.
    fix_rounds = FixRounds()
    engine_round = asyncio.create_task(
        alert_lease.run(
            alert_lease.ValkeyLease.from_url(config.valkey_url),
            lambda: lease_round(alerts, fixes, watch, fix_rounds),
            alerts.reconcile_storage,
            lambda: sweep(alerts, fixes),
        )
    )
    try:
        await server.serve()
    finally:
        engine_round.cancel()
        await fix_rounds.stop()
        watching.cancel()
        await watch.aclose()
        for subscription in subscriptions:
            await subscription.close()


def main() -> None:
    asyncio.run(serve())


if __name__ == "__main__":
    main()
