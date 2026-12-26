"""The one engine's wiring (main.py's): the alert engine and its event sources (#1302), the
fixes under its lease (#1304), the platform's sweep, and the reminders before the doors open
(#1602), each round under the alert engine's Valkey lease, so one container runs them."""

from __future__ import annotations

import asyncio
import logging
import os
from datetime import UTC, datetime

import asyncpg
import httpx
from lanstage_kit import Bus, Event, ServiceIdentity, Subscription, TenantResolver, tenant_scope
from lanstage_kit.access import modules_off

from .alert_clients import OtherParts, TenantsAudit
from .alert_db import PgAlertStore
from .alert_engine import RETENTION, AlertEngine
from .alert_facts import on_event
from .db import PgStore
from .event_owners import ScreenApi
from .fix_clients import FixClients
from .fix_db import PgFixStore
from .fix_engine import FixEngine
from .health import HealthWatch
from .parts_api import PartsApi
from .ready_reads import Readiness, Users, read_readiness
from .ready_reminders import ReadyReminders
from .ready_reminders_db import PgReminderStore

log = logging.getLogger("lanstage.admin")


def tenants_url() -> str:
    url = os.environ.get("LANSTAGE_TENANTS_URL", "").strip()
    if not url:
        raise SystemExit("missing environment variable(s): LANSTAGE_TENANTS_URL")
    return url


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
    alerts: AlertEngine,
    fixes: FixEngine,
    watch: HealthWatch,
    rounds: FixRounds,
    reminders: ReadyReminders,
) -> None:
    """One round of the one engine: the alerts, then a fixes round on the facts it just kept,
    unless the last one still runs, then the reminders (at most once a minute). The fixes' and
    the reminders' trouble never holds the alerts' storage read or sweep."""
    await alerts.tick(watch.latest)
    rounds.start(fixes)
    try:
        await reminders.round()
    except Exception:
        log.exception("reminders round failed")


def ready_reminders(
    pool: asyncpg.Pool,
    bus: Bus,
    identity: ServiceIdentity,
    resolver: TenantResolver,
    parts: PartsApi,
    users: Users,
) -> ReadyReminders:
    """The reminders before the doors open (#1602): the drafts from tenants, each event's
    readiness as the ready list reads it, unless the bot is switched off there."""

    async def readiness(tenant: str) -> Readiness | None:
        ctx = await resolver.by_id(tenant)
        off = modules_off(ctx["flags"]) if ctx else ()
        if ctx is None or ctx["status"] != "draft" or "bot" in off:
            return None
        with tenant_scope(tenant):
            return await read_readiness(parts, tenant, off, users)

    clock = lambda: datetime.now(UTC)  # noqa: E731
    agenda = os.environ.get("LANSTAGE_AGENDA_URL", "http://agenda:8080")
    others = OtherParts(tenants_url(), agenda, identity, httpx.AsyncClient(timeout=5.0), clock)
    return ReadyReminders(others.drafts, readiness, PgReminderStore(pool), bus, clock)
