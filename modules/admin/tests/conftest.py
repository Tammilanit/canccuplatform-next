"""Shared fixtures: a fake Discord, a clock, a fake tenants registry and the app behind Caddy."""

from __future__ import annotations

import base64
import hashlib
import logging
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from fakes import FakeClients, FakeOthers, FakeParts, FakeScreen, FakeTenants
from lanstage_kit import (
    AdminClient,
    Bus,
    Event,
    Health,
    RightsChecker,
    ServiceIdentity,
    TenantResolver,
    tenant_scope,
)
from lanstage_kit.access import TenantContext
from lanstage_kit.rights import Session
from lanstage_kit.testing import MemoryStreamStore
from starlette.types import ASGIApp, Receive, Scope, Send

from lanstage_admin.acting import Acting
from lanstage_admin.acting_db import MemoryActingStore
from lanstage_admin.alert_engine import AlertEngine
from lanstage_admin.alert_store import MemoryAlertStore
from lanstage_admin.app import create_app
from lanstage_admin.auth import Auth
from lanstage_admin.auth_memory import MemoryAuthStore
from lanstage_admin.auth_routes import OnEvent
from lanstage_admin.db import MemoryStore, Store
from lanstage_admin.declarations import load_declarations
from lanstage_admin.dev_sign_in import DevSignIn
from lanstage_admin.dev_sign_in_db import MemoryDevStore
from lanstage_admin.discord import Discord
from lanstage_admin.event_owners import TenantsApi
from lanstage_admin.fix_actions import FixActions
from lanstage_admin.fix_engine import FixEngine
from lanstage_admin.fix_store import MemoryFixStore
from lanstage_admin.health import HealthWatch
from lanstage_admin.parts_api import PARTS, PartsApi
from lanstage_admin.platform_sign_in import Flags, Platform
from lanstage_admin.profile import make_validator
from lanstage_admin.service import Service

ROOT = Path(__file__).resolve().parents[3]
PUBLIC = "https://admin.example.test"
SERVICE_KEY = b"admin-tests-service-key-0123456789ab"
CALLBACK = "/admin/sign-in/callback"
START = datetime(2026, 11, 7, 12, 0, tzinfo=UTC)
SIGNIN_HOST = "signin.example.test"
SUPERADMIN_HOST = "super.example.test"
TAILNET_IP = "100.101.102.103"
BOT_ADMIN_KEY = "admin-tests-bot-admin-key-0123456789abcdef"


def tenant_context(tenant_id: str) -> TenantContext:
    return {
        "tenant_id": tenant_id,
        "status": "live",
        "primary_hostname": None,
        "time_zone": "UTC",
        "info_page_mode": "public",
        "membership": "open",
        "admin_access": "internet",
        "screen_access": "internet",
        "venue": None,
        "venue_ip_check": {"enabled": True, "disabled_until": None, "reason": None},
        "flags_version": 0,
        "flags": {},
    }


def fake_resolver(
    hosts: dict[str, str],
    ids: tuple[str, ...] = (),
    archived: tuple[str, ...] = (),
    event: dict[str, str] | None = None,
) -> TenantResolver:
    """The kit's resolver against a fake tenants module that knows `hosts` (host -> tenant),
    and by id those tenants plus `ids` and the `archived` ones."""

    def registry(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/tenants/current":  # what the shell's header names
            known = hosts.get(request.headers["host"])
            body = {"id": known, "name": "Demo Event", "status": "live", "time_zone": "UTC"}
            body |= event or {}
            if body["status"] == "draft" and "cookie" not in request.headers:
                # As tenants hides a draft from guests; it names it to a member's session.
                body = {"id": known, "status": "draft"}
            return httpx.Response(200 if known else 404, json=body)
        by_id = request.url.path.removeprefix("/internal/tenants/tenants/")
        if by_id != request.url.path:
            tenant = by_id if by_id in {*hosts.values(), *ids, *archived} else None
        else:
            tenant = hosts.get(request.url.params.get("host", ""))
        if tenant is None:
            return httpx.Response(404, json={"error": {"code": "not_found", "message": "x"}})
        context = tenant_context(tenant)
        if event and "time_zone" in event:  # one event record behind both answers
            context["time_zone"] = event["time_zone"]
        if tenant in archived:
            context["status"] = "archived"
        return httpx.Response(200, json=context)

    return TenantResolver(
        "http://tenants",
        platform_hosts=[SIGNIN_HOST, SUPERADMIN_HOST],
        http=httpx.AsyncClient(transport=httpx.MockTransport(registry)),
    )


class StoreProbe:
    """Leak probe for a settings store: the memory twin or Postgres."""

    def __init__(self, store: Store) -> None:
        self.store = store

    async def seed(self, tenant: str, marker: str) -> None:
        await self.store.put_settings("screen", 0, {"title": marker})
        await self.store.set_profile({"name": marker}, loaded_by="u_1")
        await self.store.record_profile("saved", marker, "u_1")

    async def read(self, tenant: str) -> object:
        history = [e.profile_name for e in await self.store.profile_history(5)]
        return [await self.store.get_settings("screen"), await self.store.get_profile(), history]


@dataclass
class FakeDiscord:
    """Discord's token and user endpoints; checks the PKCE verifier against the challenge."""

    users: dict[str, dict[str, object]] = field(default_factory=dict)
    challenges: dict[str, str] = field(default_factory=dict)
    token_requests: list[dict[str, list[str]]] = field(default_factory=list)

    def handler(self, request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/v10/oauth2/token":
            form = parse_qs(request.content.decode())
            self.token_requests.append(form)
            code = form["code"][0]
            verifier = form["code_verifier"][0].encode()
            digest = base64.urlsafe_b64encode(hashlib.sha256(verifier).digest()).rstrip(b"=")
            if code not in self.users or self.challenges.get(code) != digest.decode():
                return httpx.Response(400, json={"error": "invalid_grant"})
            return httpx.Response(200, json={"access_token": f"at-{code}", "token_type": "Bearer"})
        if request.url.path == "/api/v10/users/@me":
            code = request.headers["authorization"].removeprefix("Bearer at-")
            return httpx.Response(200, json=self.users[code])
        return httpx.Response(404)


@dataclass
class FakeSuperadmins:
    """The tenants module's superadmin record (`/internal/tenants/superadmins/…`, #1301): the
    Discord ids in `flagged` are superadmins; `down` stops it answering."""

    flagged: set[str] = field(default_factory=set)
    recorded: list[tuple[str, str, str, bool]] = field(default_factory=list)
    by_user: dict[str, Flags] = field(default_factory=dict)
    down: bool = False

    async def record(self, user_id: str, discord_id: str, name: str, mfa_enabled: bool) -> Flags:
        if self.down:
            raise httpx.ConnectError("tenants does not answer")
        self.recorded.append((user_id, discord_id, name, mfa_enabled))
        self.by_user[user_id] = Flags(discord_id in self.flagged, mfa_enabled)
        return self.by_user[user_id]

    async def flags(self, user_id: str) -> Flags:
        if self.down:
            raise httpx.ConnectError("tenants does not answer")
        return self.by_user.get(user_id, Flags(False, False))

    def remove(self, user_id: str) -> None:
        self.by_user[user_id] = Flags(False, self.by_user[user_id].mfa_enabled)


@dataclass
class World:
    client: httpx.AsyncClient
    internal: httpx.AsyncClient
    """Another module on admin's internal address (`admin:8080`), not through Caddy."""
    service: Service
    auth: Auth
    store: MemoryAuthStore
    streams: MemoryStreamStore
    discord: FakeDiscord
    clock: list[datetime]
    checker: RightsChecker
    watch: HealthWatch
    tenants: FakeTenants
    screen: FakeScreen
    acting: Acting
    dev: DevSignIn
    event: dict[str, str] = field(default_factory=dict)
    """What `GET /api/tenants/current` adds for the shell's event (set before the first page)."""
    superadmins: FakeSuperadmins = field(default_factory=FakeSuperadmins)
    alerts: AlertEngine | None = None
    audits: list[tuple[object, ...]] = field(default_factory=list)
    fixes: FixActions | None = None
    parts: FakeParts = field(default_factory=FakeParts)

    def browser(self, session: str | None = None) -> httpx.AsyncClient:
        """Another browser, optionally holding a session cookie."""
        cookies = {"lanstage_session": session} if session else {}
        return httpx.AsyncClient(transport=self.client._transport, base_url=PUBLIC, cookies=cookies)

    async def sign_in(
        self,
        discord_id: str,
        name: str,
        *,
        path: str = "/admin/sign-in",
        data: dict[str, str] | None = None,
    ) -> httpx.Response:
        """Run the browser's round trip; returns the callback response."""
        start = await self.client.post(path, data=data or {})
        assert start.status_code == 303, start.text
        query = parse_qs(urlsplit(start.headers["location"]).query)
        code = f"code-{discord_id}"
        self.discord.users[code] = {"id": discord_id, "username": name, "global_name": name}
        self.discord.challenges[code] = query["code_challenge"][0]
        return await self.client.get(
            "/admin/sign-in/callback", params={"code": code, "state": query["state"][0]}
        )


@pytest.fixture
def world(tmp_path: Path) -> World:
    clock = [START]
    event: dict[str, str] = {}
    streams = MemoryStreamStore()
    bus = Bus(streams, "admin")
    service = Service(
        MemoryStore(),
        bus,
        make_validator(ROOT / "contracts/profile.schema.json"),
        tmp_path,
        load_declarations(Path(__file__).parents[1] / "declarations"),
        demo_dir=ROOT / "events/demo",
    )
    fake = FakeDiscord()
    discord = Discord(
        "client-1",
        "secret-1",
        f"{PUBLIC}/admin/sign-in/callback",
        httpx.AsyncClient(transport=httpx.MockTransport(fake.handler)),
    )
    store = MemoryAuthStore()
    superadmins = FakeSuperadmins()
    platform = Platform(
        SUPERADMIN_HOST,
        Discord(
            "client-1",
            "secret-1",
            f"https://{SUPERADMIN_HOST}/admin/sign-in/callback",
            httpx.AsyncClient(transport=httpx.MockTransport(fake.handler)),
        ),
        superadmins,
        ("100.64.0.0/10",),
    )
    acting = Acting(MemoryActingStore(store), BOT_ADMIN_KEY.encode(), lambda: clock[0])
    holder: list[RightsChecker] = []
    dev_store = MemoryDevStore(store)
    auth = Auth(
        store,
        bus,
        PUBLIC,
        discord,
        now=lambda: clock[0],
        on_session_end=lambda session_id: holder[0].forget_session(session_id),
        acting=(
            acting := Acting(MemoryActingStore(store), BOT_ADMIN_KEY.encode(), lambda: clock[0])
        ),
        dev=dev_store,
        platform=platform,
    )
    dev = DevSignIn(auth, dev_store, "dev")

    async def authorize(cookie: str | None, right: str) -> Session:
        return await holder[0].check(cookie, right)

    async def viewer(cookie: str | None) -> Session:
        return await holder[0].session(cookie)

    watch = HealthWatch(Health("admin", "dev", {}), {}, clock=lambda: clock[0])
    tenants = FakeTenants()
    screen = FakeScreen()
    parts = FakeParts()
    identity = ServiceIdentity("admin", SERVICE_KEY)
    audits: list[tuple[object, ...]] = []

    async def alert_settings(tenant: str) -> dict[str, object]:
        with tenant_scope(tenant):
            return (await service.store.get_settings("admin"))[1]

    async def audit(*entry: object) -> None:
        audits.append(entry)

    alerts = AlertEngine(
        MemoryAlertStore(), bus, FakeOthers(), alert_settings, audit, lambda: clock[0]
    )
    fix_engine = FixEngine(MemoryFixStore(), alerts, FakeClients(), lambda: clock[0])
    alerts.extra = fix_engine.facts
    fixes = FixActions(fix_engine, lambda: watch.latest)
    app = create_app(
        service,
        watch,
        authorize,
        auth,
        fake_resolver(
            {"admin.example.test": "demo"}, ids=("other",), archived=("gone",), event=event
        ),
        holder_event(holder),
        identity=identity,
        viewer=viewer,  # as main.py reads sessions: through the rights checker
        tenants_api=TenantsApi(
            "http://tenants", httpx.AsyncClient(transport=httpx.MockTransport(tenants.handler))
        ),
        dev=dev,
        alerts=alerts,
        fixes=fixes,
        parts_api=PartsApi(
            {m: f"http://{m}" for m in PARTS},
            httpx.AsyncClient(transport=httpx.MockTransport(parts.handler)),
            identity,
        ),
    )
    internal = httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://admin:8080"
    )
    asgi = httpx.ASGITransport(app=caddy(app))
    checker = RightsChecker(
        AdminClient("http://t", httpx.AsyncClient(transport=asgi, base_url="http://t")),
        wall_clock=lambda: clock[0],
    )
    holder.append(checker)
    client = httpx.AsyncClient(transport=asgi, base_url=PUBLIC)
    return World(
        client,
        internal,
        service,
        auth,
        store,
        streams,
        fake,
        clock,
        checker,
        watch,
        tenants,
        screen,
        acting,
        dev,
        event,
        superadmins,
        alerts,
        audits,
        fixes,
        parts,
    )


def caddy(app: ASGIApp) -> ASGIApp:
    """Strips /admin from page paths as deploy/Caddyfile does; cookie paths see the full path."""

    async def proxy(scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["path"].startswith("/admin/"):
            path = scope["path"].removeprefix("/admin")
            scope = {**scope, "path": path, "raw_path": path.encode()}
        await app(scope, receive, send)

    return proxy


def holder_event(holder: list[RightsChecker]) -> OnEvent:
    async def on_event(event: Event) -> None:
        await holder[0].handle_event(event)

    return on_event


async def first_run_code(world: World, caplog: pytest.LogCaptureFixture) -> str:
    with caplog.at_level(logging.INFO, logger="lanstage.admin"):
        code = await world.auth.issue_first_run_code()
    assert code is not None
    assert any(code in r.getMessage() for r in caplog.records)
    return code


async def owner_and_member(world: World, caplog: pytest.LogCaptureFixture) -> tuple[str, str]:
    code = await first_run_code(world, caplog)
    await world.sign_in("2002", "Aino")
    member = world.client.cookies["lanstage_session"]
    world.client.cookies.clear()
    await world.sign_in("1001", "Olli", path="/admin/first-run", data={"code": code})
    return world.client.cookies["lanstage_session"], member
