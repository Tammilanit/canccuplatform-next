"""Everything a route needs, built once in main.py (or by the tests) and kept on `app.state`."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any, Protocol

from lanstage_kit import Bus, Outbox, SecretBox
from lanstage_kit.access import TenantContext
from lanstage_kit.rights import Session
from starlette.requests import Request

from .db import Db

if TYPE_CHECKING:
    from .push import Pusher


class Rights(Protocol):
    async def session(self, cookie_header: str | None) -> Session: ...

    async def from_headers(self, headers: Mapping[str, str]) -> Session: ...


class Settings(Protocol):
    """The kit's SettingsClient, for the tenant in scope."""

    async def ensure(self) -> None: ...

    async def load(self) -> None: ...

    async def write(self, values: dict[str, Any], *, actor_user_id: str) -> None: ...

    def get(self, key: str, default: Any = None) -> Any: ...


class Audit(Protocol):
    """`POST /internal/tenants/audit` (contracts/tenants.md, Audit log)."""

    async def append(
        self, tenant_id: str, actor_user_id: str, action: str, target: dict[str, str]
    ) -> None: ...


class Tenants(Protocol):
    """The kit's lookup of another event by its id (contracts/tenants.md, Another event by its
    id): for internal callers, whose request names no event by its hostname."""

    async def by_id(self, tenant_id: str) -> TenantContext | None: ...


class Agenda(Protocol):
    """`GET /internal/agenda/items?tenant_id=` (contracts/agenda.md, Reading): every item of the
    event. Raises when the agenda cannot answer."""

    async def items(self, tenant_id: str) -> dict[str, Any]: ...


class Users(Protocol):
    """`GET /internal/tenants/users/{user_id}`: the user's Discord id, or None while the tenants
    module does not know the user (or does not serve the read yet, #150)."""

    async def discord_id(self, user_id: str) -> str | None: ...


class Hub(Protocol):
    """The person's view of the venue's Wi-Fi, of what is on now and of the live announcements
    (hub.HubReader)."""

    async def venue_wifi(
        self, host: str, cookie: str | None, client_ip: str | None = None
    ) -> list[dict[str, Any]]: ...

    async def agenda_now(
        self, host: str, cookie: str | None, client_ip: str | None = None, zone: str | None = None
    ) -> dict[str, Any] | None: ...

    async def announcements(
        self, host: str, cookie: str | None, client_ip: str | None = None
    ) -> list[dict[str, Any]] | None: ...

    async def agenda_kinds(self, host: str, cookie: str | None) -> list[dict[str, Any]] | None: ...

    async def agenda_schedule(
        self, host: str, cookie: str | None, client_ip: str | None = None
    ) -> dict[str, Any]: ...

    async def tournament_play(self, host: str, cookie: str | None) -> dict[str, Any]: ...


class NowSources(Protocol):
    """Now's other reads (now_sources.NowReader); None from one: that module did not answer."""

    async def screen_now(
        self, host: str, cookie: str | None, client_ip: str | None, zone: str | None
    ) -> dict[str, Any] | None: ...

    async def pizza_orders(
        self, host: str, cookie: str | None, client_ip: str | None
    ) -> list[dict[str, Any]] | None: ...

    async def summary(
        self, module: str, host: str, cookie: str, lang: str
    ) -> list[dict[str, Any]] | None: ...

    async def hot_game(self, tenant_id: str) -> dict[str, Any] | None: ...


class Crew(Protocol):
    """Admin's `GET /internal/admin/people/with-role`: the role holders' user ids
    (crew_test.CrewReader)."""

    async def role_holders(self, tenant_id: str) -> list[str]: ...


def utc_now() -> datetime:
    return datetime.now(UTC)


@dataclass
class Deps:
    db: Db
    bus: Bus
    rights: Rights
    settings: Settings
    audit: Audit
    secrets: SecretBox
    tenants: Tenants
    push: Pusher
    outbox: Outbox
    agenda: Agenda
    users: Users
    hub: Hub | None = None
    """None leaves the check-in's done page without its Wi-Fi and "Now" rows."""
    now_sources: NowSources | None = None
    """None leaves Now with only the agenda's, Moments' and the venue's boxes."""
    crew: Crew | None = None
    """Admin's list of role holders, for the crew test (crew_test.py); None answers 503."""
    event_settings: Settings | None = None
    """Admin's own settings (module `admin`), for the event's `language` (language.py, #1601);
    None reads English."""
    now: Callable[[], datetime] = field(default=utc_now)
    check_in_keys: dict[str, bytes | None] = field(default_factory=dict)
    """Each event's opened check-in key, by tenant id: a key never changes once made, only its
    seal does, so the process may keep it. None: the key did not open, and that was logged."""


def deps(request: Request) -> Deps:
    value: Deps = request.app.state.deps
    return value
