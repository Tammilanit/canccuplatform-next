"""The app against a real Postgres (RLS cannot be faked), with a fake admin session, settings and
tenants module.

Skipped unless LANSTAGE_DATABASE_URL is set; CI runs them in the `module (agenda)` job.
"""

from __future__ import annotations

import json
import os
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from lanstage_kit import Bus, Health, ServiceIdentity, TenantResolver, current_tenant
from lanstage_kit.access import TenantContext
from lanstage_kit.errors import AdminUnavailable, NotSignedIn
from lanstage_kit.rights import Session, session_id_from_cookie
from lanstage_kit.testing import MemoryStreamStore, require_test_database_url

from lanstage_agenda import posts
from lanstage_agenda.app import create_app
from lanstage_agenda.db import Db
from lanstage_agenda.deps import Deps

URL = os.environ.get("LANSTAGE_DATABASE_URL")
NOW = datetime(2026, 11, 20, 17, 0, tzinfo=UTC)
WRITE = "agenda.items.write"
CREW = "agenda.crew.read"
KEY = b"k" * 32


def context(tenant_id: str) -> TenantContext:
    return {
        "tenant_id": tenant_id,
        "status": "live",
        "primary_hostname": None,
        "time_zone": "UTC",
        "info_page_mode": "public",
        "membership": "open",
        "admin_access": "internet",
        "venue": None,
        "venue_ip_check": {"enabled": True, "disabled_until": None, "reason": None},
        "flags_version": 0,
        "flags": {},
    }


@dataclass
class FakeRights:
    sessions: dict[str, Session] = field(default_factory=dict)

    async def session(self, cookie: str | None) -> Session:
        found = self.sessions.get(session_id_from_cookie(cookie) or "")
        if found is None:
            raise NotSignedIn("sign in first")
        return found

    def sign_in(self, user_id: str, *rights: str) -> dict[str, str]:
        expires = NOW + timedelta(days=30)
        self.sessions[user_id] = Session(user_id, user_id, frozenset(rights), expires)
        return {"cookie": f"lanstage_session={user_id}"}


@dataclass
class FakeSettings:
    """Per tenant, like the kit's SettingsClient; unset keys take the declared default."""

    values: dict[str, dict[str, Any]] = field(default_factory=dict)
    down: bool = False

    async def ensure(self) -> None:
        if self.down:
            raise AdminUnavailable("admin unreachable")

    def get(self, key: str, default: Any = None) -> Any:
        return self.values.get(current_tenant() or "", {}).get(key, default)


@dataclass
class Env:
    db: Db
    rights: FakeRights
    settings: FakeSettings
    store: MemoryStreamStore
    contexts: dict[str, TenantContext]
    app: Any
    clock: list[datetime]
    deps: Deps
    resolver: TenantResolver
    identity: ServiceIdentity

    def client(self, host: str = "a.example.test") -> httpx.AsyncClient:
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app, client=("198.51.100.7", 5000)),
            base_url=f"http://{host}",
        )

    def internal(self) -> httpx.AsyncClient:
        """A module on the stack's network: no event hostname, no session."""
        return self.internal_to(self.app)

    def internal_to(self, app: Any) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://agenda:8080"
        )

    def writer(self, *rights: str) -> dict[str, str]:
        return self.rights.sign_in("u_org", WRITE, CREW, *rights)

    def events(self) -> list[dict[str, Any]]:
        return [json.loads(v) for c in self.store.calls for v in c.fields.values()]


HOSTS = {"a.example.test": "ev-a", "b.example.test": "ev-b"}
# The event as GET /api/tenants/current tells it: started, and not over while the tests run.
EVENT = {
    "name": "Demo Event",
    "status": "live",
    "time_zone": "UTC",
    "starts_at": "2026-01-02T09:00:00Z",
    "ends_at": "2099-01-04T18:00:00Z",
}


@pytest.fixture
async def env() -> AsyncIterator[Env]:
    if not URL:
        pytest.skip("needs LANSTAGE_DATABASE_URL")
    await require_test_database_url(URL)  # before connect: it migrates
    db = await Db.connect(URL)
    async with db.pool.acquire() as conn:  # the login role: RLS does not bind it
        await conn.execute(
            "TRUNCATE agenda_state, agenda_kinds, agenda_items, agenda_timers,"
            " agenda_timer_tenants, agenda_sessions, agenda_templates, agenda_changes, agenda_undo,"
            " agenda_outbox, agenda_outbox_tenants, agenda_reminders_fired, agenda_last_post"
        )
    contexts = {tid: context(tid) for tid in HOSTS.values()}

    def registry(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/tenants/current":  # the shell's header (TenantResolver.event)
            tid = HOSTS.get(request.headers.get("host", ""))
            if tid is None:
                return httpx.Response(404, json={"error": {"code": "not_found", "message": "x"}})
            return httpx.Response(200, json={"id": tid, **EVENT})
        by_id = request.url.path.removeprefix("/internal/tenants/tenants/")
        tid = by_id if by_id in contexts else HOSTS.get(request.url.params.get("host", ""))
        if tid is None:
            return httpx.Response(404, json={"error": {"code": "not_found", "message": "x"}})
        return httpx.Response(200, json=contexts[tid])

    resolver = TenantResolver(
        "http://tenants",
        http=httpx.AsyncClient(transport=httpx.MockTransport(registry)),
        cache_seconds=0,
    )
    store = MemoryStreamStore()
    rights = FakeRights()
    settings = FakeSettings()
    clock = [NOW]
    bus = Bus(store, "agenda")
    d = Deps(
        db=db,
        bus=bus,
        rights=rights,
        settings=settings,
        outbox=posts.Outbox(bus, db),
        now=lambda: clock[0],
    )
    identity = ServiceIdentity("agenda", KEY)
    # The tests' stack is a dev server's: the test-run cleanup's paths are on (dev_cleanup.py).
    app = create_app(d, Health("agenda", "dev", {}), resolver, identity, dev_tools=True)
    yield Env(db, rights, settings, store, contexts, app, clock, d, resolver, identity)
    await db.close()


def at(minutes: int) -> str:
    """A time `minutes` after NOW, as the API writes it."""
    return (NOW + timedelta(minutes=minutes)).isoformat().replace("+00:00", "Z")
