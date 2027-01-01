"""The app against a real Postgres (RLS cannot be faked), with a fake admin session and DNS.

Skipped unless LANSTAGE_DATABASE_URL is set; CI runs them in the `module (tenants)` job.
"""

from __future__ import annotations

import json
import os
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from fake_s3 import FakeS3
from lanstage_kit import Bus, Health, SecretBox, ServiceIdentity
from lanstage_kit.errors import NotSignedIn
from lanstage_kit.rights import Session, session_id_from_cookie
from lanstage_kit.testing import MemoryStreamStore, require_test_database_url

from lanstage_tenants.app import create_app
from lanstage_tenants.caller import Caller
from lanstage_tenants.core import Files
from lanstage_tenants.db import Db
from lanstage_tenants.deps import Buckets, Deps
from lanstage_tenants.users import AdminUser

URL = os.environ.get("LANSTAGE_DATABASE_URL")
SERVICE_KEY = b"tenants-tests-service-key-0123456789"
SUPERADMIN_HOST = "super.example.test"
TABLES = (
    "storage_items, storage_targets, storage_counts, audit, venue_info, tenant_flags,"
    " event_admins, hostnames, tenants, venues, users"
)


@dataclass
class FakeRights:
    """Admin's `GET /api/admin/session`, keyed by the session cookie."""

    sessions: dict[str, Session] = field(default_factory=dict)
    forgotten: list[str] = field(default_factory=list)

    async def session(self, cookie: str | None) -> Session:
        found = self.sessions.get(session_id_from_cookie(cookie) or "")
        if found is None:
            raise NotSignedIn("sign in first")
        return found

    def sign_in(self, user_id: str, *rights: str, superadmin: bool = False) -> dict[str, str]:
        """`superadmin`: admin's word that this is a superadmin's platform session (#1301)."""
        expires = datetime.now(UTC) + timedelta(hours=1)
        self.sessions[user_id] = Session(user_id, user_id, frozenset(rights), expires, superadmin)
        return {"cookie": f"lanstage_session={user_id}"}

    def forget_user(self, user_id: str) -> None:
        # Recorded, not dropped: the sessions stay, like another replica's cache this call cannot
        # reach, so a test sees the guard hold without it.
        self.forgotten.append(user_id)


@dataclass
class FakeAdminUsers:
    """Admin's `GET /internal/admin/users/{user_id}`, where users live until #150."""

    users: dict[str, AdminUser] = field(default_factory=dict)
    down: bool = False

    async def get(self, user_id: str) -> AdminUser | None:
        if self.down:
            raise httpx.ConnectError("admin does not answer")
        return self.users.get(user_id)

    async def by_discord(self, discord_user_id: str) -> AdminUser | None:
        if self.down:
            raise httpx.ConnectError("admin does not answer")
        return next((u for u in self.users.values() if u.discord_user_id == discord_user_id), None)


@dataclass
class Env:
    db: Db
    deps: Deps
    rights: FakeRights
    store: MemoryStreamStore
    txt: dict[str, list[str]]
    app: Any
    users: FakeAdminUsers
    bucket: FakeS3
    addresses: dict[str, list[str]]
    """Host → the addresses the address guard's resolver answers (default: one public one)."""

    def client(self, host: str, app: Any = None) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app or self.app, client=("127.0.0.1", 5000)),
            base_url=f"http://{host}",
        )

    def module(self, caller: str, app: Any = None) -> httpx.AsyncClient:
        """Another module of the stack on the internal address, signing every request."""
        identity = ServiceIdentity(caller, SERVICE_KEY)

        async def sign(request: httpx.Request) -> None:
            request.headers.update(identity.headers("tenants"))

        client = self.client("tenants:8080", app)
        client.event_hooks["request"].append(sign)
        return client

    def app_with(self, *, ip_mode: bool) -> Any:
        return create_app(
            self.deps,
            Health("tenants", "dev", {}),
            [SUPERADMIN_HOST, "signin.example.test"],
            "dev",
            ip_mode,
            service=ServiceIdentity("tenants", SERVICE_KEY),
        )

    def events(self) -> list[tuple[str, str]]:
        """(stream, type) of every published event, in order."""
        return [
            (c.stream, json.loads(v)["type"]) for c in self.store.calls for v in c.fields.values()
        ]

    def event_data(self) -> list[tuple[str, dict[str, Any]]]:
        """(stream, data) of every published event, in order."""
        return [
            (c.stream, json.loads(v)["data"]) for c in self.store.calls for v in c.fields.values()
        ]


async def make_tenant(
    db: Db, tid: str, host: str, *, status: str = "live", admins: tuple[str, ...] = ()
) -> None:
    """A tenant at a venue that contains the test client's address, so restricted admin access
    lets the tests in."""
    async with db.tenant(tid) as conn:
        await conn.execute(
            "INSERT INTO venues (id, name, addresses) VALUES ($1, $1, '{127.0.0.0/8}')"
            " ON CONFLICT DO NOTHING",
            f"v-{tid}",
        )
        await conn.execute(
            "INSERT INTO tenants (id, name, time_zone, status, venue_id)"
            " VALUES ($1, $1, 'UTC', $2, $3)",
            tid,
            status,
            f"v-{tid}",
        )
        await conn.execute(
            "INSERT INTO hostnames (hostname, tenant_id, kind, status, is_primary)"
            " VALUES ($1, $2, 'custom', 'active', true)",
            host,
            tid,
        )
        for user_id in admins:
            await make_user(conn, user_id)
            await conn.execute("INSERT INTO event_admins (user_id) VALUES ($1)", user_id)


async def make_user(conn: Any, user_id: str, *, superadmin: bool = False, mfa: bool = True) -> None:
    await conn.execute(
        "INSERT INTO users (id, discord_id, name, superadmin, mfa_enabled, audit_ref)"
        " VALUES ($1, $1, $1, $2, $3, 'aud_' || $1) ON CONFLICT (id) DO NOTHING",
        user_id,
        superadmin,
        mfa,
    )


async def sign_in_superadmin(env: Env) -> dict[str, str]:
    async with env.db.platform() as conn:
        await make_user(conn, "u_super", superadmin=True)
    return env.rights.sign_in("u_super", superadmin=True)


@pytest.fixture
async def env(tmp_path: Path) -> AsyncIterator[Env]:
    if not URL:
        pytest.skip("needs LANSTAGE_DATABASE_URL")
    await require_test_database_url(URL)  # before connect: it migrates
    db = await Db.connect(URL)
    async with db.pool.acquire() as conn:  # the login role: RLS and grants do not bind it
        await conn.execute(f"TRUNCATE {TABLES}, platform_audit")
    store = MemoryStreamStore()
    rights = FakeRights()
    users = FakeAdminUsers()
    txt: dict[str, list[str]] = {}

    async def lookup(name: str) -> list[str]:
        return txt.get(name, [])

    bucket = FakeS3()
    addresses: dict[str, list[str]] = {}

    async def resolve(host: str) -> list[str]:
        return addresses.get(host, ["1.1.1.1"])

    deps = Deps(
        db=db,
        bus=Bus(store, "tenants"),
        caller=Caller(db, rights, SUPERADMIN_HOST),  # type: ignore[arg-type]
        files=Files(str(tmp_path)),
        declared_flags={"bot.stats": False, "screen.pulse": True},
        txt_lookup=lookup,
        platform_domain="example.test",
        reserved_hosts=frozenset({SUPERADMIN_HOST, "signin.example.test"}),
        users=users,
        buckets=Buckets(
            box=SecretBox({1: os.urandom(32)}, 1),
            http=bucket.client(),
            resolve=resolve,
        ),
    )
    app = create_app(
        deps,
        Health("tenants", "dev", {}),
        [SUPERADMIN_HOST, "signin.example.test"],
        service=ServiceIdentity("tenants", SERVICE_KEY),
    )
    yield Env(db, deps, rights, store, txt, app, users, bucket, addresses)
    await db.close()
