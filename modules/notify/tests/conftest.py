"""The app against a real Postgres (RLS cannot be faked), with a fake admin session, settings and
tenants module.

Skipped unless LANSTAGE_DATABASE_URL is set; CI runs them in the `module (notify)` job.
"""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from fakepush import FakePushService
from lanstage_kit import (
    Bus,
    Event,
    Health,
    Outbox,
    SecretBox,
    ServiceIdentity,
    TenantResolver,
    current_tenant,
    tenant_scope,
)
from lanstage_kit.access import TenantContext
from lanstage_kit.errors import AdminError, AdminUnavailable, NotSignedIn
from lanstage_kit.rights import Session, session_id_from_cookie
from lanstage_kit.testing import MemoryStreamStore, require_test_database_url

from lanstage_notify import consumer
from lanstage_notify.app import create_app
from lanstage_notify.db import Db
from lanstage_notify.deps import Deps
from lanstage_notify.push import Pusher
from lanstage_notify.webpush import Vapid, keygen, load_private_key

URL = os.environ.get("LANSTAGE_DATABASE_URL")
NOW = datetime(2026, 11, 20, 17, 0, tzinfo=UTC)
TOPICS = "notify.topics.write"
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
    writes: list[tuple[str, dict[str, Any], str]] = field(default_factory=list)
    meanwhile: list[dict[str, Any]] = field(default_factory=list)
    """Writes someone else makes in admin just before each of ours: ours is then stale."""

    async def ensure(self) -> None:
        if self.down:
            raise AdminUnavailable("admin unreachable")

    async def load(self) -> None:
        await self.ensure()

    async def write(self, values: dict[str, Any], *, actor_user_id: str) -> None:
        await self.ensure()
        tenant = current_tenant() or ""
        if self.meanwhile:
            self.values.setdefault(tenant, {}).update(self.meanwhile.pop(0))
            raise AdminError("stale", status=409, code="version_conflict")
        self.values.setdefault(tenant, {}).update(values)
        self.writes.append((tenant, values, actor_user_id))

    def get(self, key: str, default: Any = None) -> Any:
        return self.values.get(current_tenant() or "", {}).get(key, default)


@dataclass
class FakeAudit:
    entries: list[tuple[str, str, str, dict[str, str]]] = field(default_factory=list)
    fail: bool = False

    async def append(
        self, tenant_id: str, actor_user_id: str, action: str, target: dict[str, str]
    ) -> None:
        if self.fail:
            raise RuntimeError("tenants unreachable")
        self.entries.append((tenant_id, actor_user_id, action, target))


@dataclass
class FakeTenants:
    """The tenants module's lookup by id (contracts/tenants.md, Another event by its id)."""

    contexts: dict[str, TenantContext]

    async def by_id(self, tenant_id: str) -> TenantContext | None:
        return self.contexts.get(tenant_id)


@dataclass
class FakeAgenda:
    """`GET /internal/agenda/items` per event (contracts/agenda.md, Reading)."""

    answers: dict[str, dict[str, Any]] = field(default_factory=dict)
    down: bool = False
    reads: list[str] = field(default_factory=list)

    async def items(self, tenant_id: str) -> dict[str, Any]:
        self.reads.append(tenant_id)
        if self.down:
            raise httpx.ConnectError("agenda unreachable")
        return self.answers.get(tenant_id, {"agenda_version": 0, "items": []})


@dataclass
class FakeUsers:
    """`GET /internal/tenants/users/{user_id}`: Discord ids; an unknown user is None (404)."""

    discord: dict[str, str] = field(default_factory=dict)

    async def discord_id(self, user_id: str) -> str | None:
        return self.discord.get(user_id)


@dataclass
class FakeCrew:
    """Admin's `GET /internal/admin/people/with-role`: the role holders' user ids; `down` never
    answers."""

    user_ids: list[str] = field(default_factory=lambda: ["u_crew", "u_org"])
    down: bool = False
    asked: list[str] = field(default_factory=list)

    async def role_holders(self, tenant_id: str) -> list[str]:
        self.asked.append(tenant_id)
        if self.down:
            raise httpx.ConnectError("admin unreachable")
        return list(self.user_ids)


@dataclass
class FakeHub:
    """What the check-in's done page and the front door read as the person: the venue's Wi-Fi,
    what is on now and the live announcements (`GET /api/tenants/current/venue-info`,
    `GET /api/agenda/now`, `GET /api/moments/announcements/live`)."""

    wifi: list[dict[str, Any]] = field(default_factory=list)
    now: dict[str, Any] | None = field(default_factory=lambda: {"current": [], "next": []})
    """None: the agenda did not answer."""
    asked: list[tuple[str, str | None]] = field(default_factory=list)
    asked_now: list[tuple[str, str | None]] = field(default_factory=list)
    now_ips: list[str | None] = field(default_factory=list)
    """The visitor's address handed to agenda, as it judges the info-page mode by it."""
    live: list[dict[str, Any]] | None = field(default_factory=list)
    """Moments' live announcements (`GET /api/moments/announcements/live`); None: no answer."""
    asked_live: list[tuple[str, str | None]] = field(default_factory=list)
    kinds: list[dict[str, Any]] | None = field(
        default_factory=lambda: [{"key": "meal", "name": "Meal"}]
    )
    """The agenda's kinds (`GET /api/agenda/kinds`); None: no answer."""
    asked_kinds: list[tuple[str, str | None]] = field(default_factory=list)
    play: dict[str, Any] = field(default_factory=lambda: {"state": "signed_out"})
    """The tournament's reads for the Play tab (`me/summary`, `me/matches`, `me/sessions`)."""
    asked_play: list[tuple[str, str | None]] = field(default_factory=list)

    schedule: dict[str, Any] = field(
        default_factory=lambda: {"state": "ok", "items": [], "kinds": {}}
    )
    """Schedule's reads (`GET /api/agenda/items`, `GET /api/agenda/kinds`) as hub.py gives them."""
    asked_schedule: list[tuple[str, str | None, str | None]] = field(default_factory=list)

    async def agenda_schedule(
        self, host: str, cookie: str | None, client_ip: str | None = None
    ) -> dict[str, Any]:
        self.asked_schedule.append((host, cookie, client_ip))
        return self.schedule

    async def tournament_play(self, host: str, cookie: str | None) -> dict[str, Any]:
        self.asked_play.append((host, cookie))
        return self.play

    async def venue_wifi(self, host: str, cookie: str | None) -> list[dict[str, Any]]:
        self.asked.append((host, cookie))
        return self.wifi

    async def agenda_now(
        self, host: str, cookie: str | None, client_ip: str | None = None
    ) -> dict[str, Any] | None:
        self.asked_now.append((host, cookie))
        self.now_ips.append(client_ip)
        return self.now

    async def announcements(
        self, host: str, cookie: str | None, client_ip: str | None = None
    ) -> list[dict[str, Any]] | None:
        self.asked_live.append((host, cookie))
        return self.live

    async def agenda_kinds(self, host: str, cookie: str | None) -> list[dict[str, Any]] | None:
        self.asked_kinds.append((host, cookie))
        return self.kinds


@dataclass
class Env:
    db: Db
    rights: FakeRights
    settings: FakeSettings
    store: MemoryStreamStore
    contexts: dict[str, TenantContext]
    app: Any
    clock: list[datetime]
    audit: FakeAudit
    deps: Deps
    push: FakePushService
    agenda: FakeAgenda
    users: FakeUsers
    hub: FakeHub = field(default_factory=FakeHub)
    events: dict[str, dict[str, Any]] = field(default_factory=dict)
    """What `GET /api/tenants/current` adds for an event's poster, by hostname."""
    crew: FakeCrew = field(default_factory=FakeCrew)

    def client(self, host: str = "a.example.test") -> httpx.AsyncClient:
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app, client=("198.51.100.7", 5000)),
            base_url=f"http://{host}",
        )

    def internal(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app), base_url="http://notify:8080"
        )

    def admin(self) -> dict[str, str]:
        return self.rights.sign_in("u_org", TOPICS)

    async def register(self, reg: dict[str, Any], module: str | None = None) -> httpx.Response:
        caller = ServiceIdentity(module or reg["owner"], KEY)
        async with self.internal() as c:
            return await c.put(
                f"/internal/notify/topic-types/{reg['key']}",
                json=reg,
                headers=caller.headers("notify"),
            )

    async def subscribe(
        self,
        name: str,
        headers: dict[str, str] | None = None,
        preferences: dict[str, Any] | None = None,
        host: str = "a.example.test",
    ) -> httpx.Response:
        body: dict[str, Any] = {"push": self.push.browser(name).subscription()}
        if preferences is not None:
            body["preferences"] = preferences
        async with self.client(host) as c:
            return await c.post("/api/notify/subscriptions", json=body, headers=headers or {})

    async def emit(
        self, tenant: str, type: str, data: dict[str, Any], *, id: str = "e1", **extra: Any
    ) -> None:
        event = Event(
            id=id,
            type=type,
            version=1,
            time=at(0),
            source=type.split(".")[0],
            data=data,
            tenant=tenant,
            **extra,
        )
        with tenant_scope(tenant):
            await consumer.handle(self.deps, event)


HOSTS = {"a.example.test": "ev-a", "b.example.test": "ev-b"}
DOWN_HOST = "down.example.test"
"""A hostname the fake tenants module fails to resolve (502), as while it is down."""


@pytest.fixture
async def env() -> AsyncIterator[Env]:
    if not URL:
        pytest.skip("needs LANSTAGE_DATABASE_URL")
    await require_test_database_url(URL)  # before connect: it migrates
    db = await Db.connect(URL)
    async with db.pool.acquire() as conn:  # the login role: RLS does not bind it
        await conn.execute(
            "TRUNCATE notify_topic_types, notify_topic_type_history, notify_topic_config,"
            " notify_notifications, notify_dedupe, notify_event_state, notify_custom_topics,"
            " notify_check_in_keys, notify_check_ins, notify_subscriptions, notify_deliveries,"
            " notify_delivery_tenants, notify_outbox, notify_outbox_tenants, notify_quiet_hours,"
            " notify_source_state, notify_agenda_tenants, notify_people, notify_follows"
        )
    contexts = {tid: context(tid) for tid in HOSTS.values()}
    events: dict[str, dict[str, Any]] = {}

    def registry(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/tenants/current":  # the poster: name, dates, state
            host = request.headers["host"]
            body = {"id": HOSTS.get(host), "name": "Demo Event", "status": "live"}
            return httpx.Response(200, json=body | events.get(host, {}))
        if request.url.params.get("host") == DOWN_HOST:
            return httpx.Response(502)
        tid = HOSTS.get(request.url.params.get("host", ""))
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
    audit = FakeAudit()
    bus = Bus(store, "notify")
    vapid = Vapid(load_private_key(keygen()))
    fake = FakePushService(vapid.public_key)
    agenda, users, hub, crew = FakeAgenda(), FakeUsers(), FakeHub(), FakeCrew()
    pusher = Pusher(vapid, httpx.AsyncClient(transport=httpx.MockTransport(fake.handler)))
    d = Deps(
        db=db,
        bus=bus,
        rights=rights,
        settings=settings,
        audit=audit,
        secrets=SecretBox({1: b"s" * 32}, 1),
        tenants=FakeTenants(contexts),
        push=pusher,
        outbox=Outbox(bus, db),
        agenda=agenda,
        users=users,
        hub=hub,
        crew=crew,
        now=lambda: clock[0],
    )
    # The tests' stack is a dev server's: the test-run cleanup's paths are on (dev_cleanup.py).
    identity = ServiceIdentity("notify", KEY)
    app = create_app(d, Health("notify", "dev", {}), resolver, identity, dev_tools=True)
    yield Env(
        db,
        rights,
        settings,
        store,
        contexts,
        app,
        clock,
        audit,
        d,
        fake,
        agenda,
        users,
        hub,
        events,
        crew,
    )
    await db.close()


def at(minutes: int) -> str:
    """A time `minutes` after NOW, as the API writes it."""
    return (NOW + timedelta(minutes=minutes)).isoformat().replace("+00:00", "Z")
