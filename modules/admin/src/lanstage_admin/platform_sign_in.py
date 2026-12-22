"""Sign-in on the superadmin hostname (#1301; contracts/admin.md, Session and rights): Discord
straight on that hostname, with no central sign-in host or hand-off code (those stay #52's).

- **Tailnet only.** The hostname answers only a client on the tailnet, by the one address Caddy
  forwards, as the dev sign-in's paths do (dev_sign_in.py); the edge Caddy's own guard (#51)
  comes on top later. Anyone else is 403 `not_on_tailnet`.
- **Only the sign-in.** Admin's other pages and paths are 404 there: their rights checks go
  through the kit, which cannot tell which hostname a cookie came from.
- **A platform session** is made only for a superadmin (the tenants module's flag) whose Discord
  account has two-factor; it holds no rights, and says `superadmin` only while the flag holds.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Protocol
from urllib.parse import unquote

import httpx
from lanstage_kit import KitError, ServiceIdentity, error_body
from lanstage_kit.access import ip_in_cidrs
from lanstage_kit.resolve import normalize_host
from starlette.requests import Request
from starlette.responses import JSONResponse, RedirectResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from .dev_sign_in import NotOnTailnet, caller_ip
from .discord import Discord
from .pages import BASE

# Admin's paths as it sees them, after Caddy strips `/admin` from the pages. The one list both
# for what the hostname answers and where its sign-in may return (`next`), so a page added here
# is also a place to come back to.
OPEN_PATHS = frozenset(
    {
        "/sign-in",
        "/sign-in/callback",
        "/sign-out",
        "/offline",
        "/health",
        "/api/admin/session",
        "/api/admin/session/sign-out",
        "/stack",  # Stack health (#1302)
        "/fixes",  # Fixes (#1304)
    }
)
OPEN_PREFIXES = ("/static/", "/api/admin/platform/", "/stack/", "/fixes/")


def serves(path: str) -> bool:
    """Whether the superadmin hostname answers admin's `path` (as admin sees it)."""
    return path in OPEN_PATHS or path.startswith(OPEN_PREFIXES)


def serves_return_path(back: str) -> bool:
    """Whether `back`, a browser's path such as `/admin/stack?part=bot`, is one the superadmin
    hostname serves; anywhere else its sign-in would land on a JSON 404."""
    path = back.partition("#")[0].partition("?")[0]
    # A dot segment, plain or as `%2e`, is resolved by the browser to some other page: the prefix
    # checked here is not where it lands.
    if any(unquote(segment) in {".", ".."} for segment in path.split("/")):
        return False
    if path.startswith("/api/"):
        return serves(path)  # Caddy strips `/admin` only from pages
    return path.startswith(f"{BASE}/") and serves(path.removeprefix(BASE))


class NotSuperadmin(KitError):
    status = 403
    code = "superadmin_required"


class MfaRequired(KitError):
    status = 403
    code = "mfa_required"


class Unavailable(KitError):
    status = 503
    code = "unavailable"


@dataclass(frozen=True)
class Flags:
    superadmin: bool
    mfa_enabled: bool


class Superadmins(Protocol):
    """The tenants module's superadmin record (contracts/tenants.md, Superadmin); raises
    httpx.HTTPError when it does not answer."""

    async def record(
        self, user_id: str, discord_id: str, name: str, mfa_enabled: bool
    ) -> Flags: ...

    async def flags(self, user_id: str) -> Flags: ...


class TenantsSuperadmins:
    """`/internal/tenants/superadmins/…`, which answers only admin's service identity."""

    def __init__(self, base_url: str, identity: ServiceIdentity, http: httpx.AsyncClient) -> None:
        self._base = base_url.rstrip("/") + "/internal/tenants/superadmins/"
        self._identity = identity
        self._http = http

    @staticmethod
    def _flags(response: httpx.Response) -> Flags:
        response.raise_for_status()
        body = response.json()
        # Only a literal true counts, as for the kit's `superadmin`.
        return Flags(body.get("superadmin") is True, body.get("mfa_enabled") is True)

    async def record(self, user_id: str, discord_id: str, name: str, mfa_enabled: bool) -> Flags:
        body = {
            "user_id": user_id,
            "discord_user_id": discord_id,
            "name": name,
            "mfa_enabled": mfa_enabled,
        }
        headers = self._identity.headers("tenants")
        response = await self._http.post(self._base + "sign-in", json=body, headers=headers)
        return self._flags(response)

    async def flags(self, user_id: str) -> Flags:
        headers = self._identity.headers("tenants")
        return self._flags(await self._http.get(self._base + user_id, headers=headers))


@dataclass
class Platform:
    """The superadmin hostname and what its sign-in needs."""

    host: str
    discord: Discord | None
    """Discord with this hostname's redirect URI; None while Discord sign-in is not set up."""
    superadmins: Superadmins
    tailnet: Sequence[str]

    def __post_init__(self) -> None:
        self.host = normalize_host(self.host) or self.host

    @property
    def origin(self) -> str:
        # Tailscale serve gives the hostname its https; plain http never carries its cookies.
        return f"https://{self.host}"

    def on_host(self, request: Request) -> bool:
        return normalize_host(request.headers.get("host")) == self.host

    def binding(self, request: Request) -> bool | None:
        """Which sessions this request may use: the platform's on its hostname, a tenant-side one
        from a browser elsewhere (Caddy always forwards the client's address), any on admin's
        internal address, where the kit asks for every module."""
        if self.on_host(request):
            return True
        return False if "x-forwarded-for" in request.headers else None

    async def admit(self, user_id: str, discord_id: str, name: str, mfa_enabled: bool) -> None:
        """Records the sign-in with the tenants module; refuses anyone it may not make a session
        for, so a refused person leaves no session behind."""
        try:
            flags = await self.superadmins.record(user_id, discord_id, name, mfa_enabled)
        except httpx.HTTPError as exc:
            raise Unavailable("the platform's registry did not answer; try again soon") from exc
        if not flags.superadmin:
            raise NotSuperadmin("This Discord account is not a superadmin of this platform.")
        if not mfa_enabled:
            raise MfaRequired(
                "Turn on two-factor in Discord (User Settings, My Account), then sign in again."
            )

    async def still_superadmin(self, user_id: str, mfa_enabled: bool) -> bool:
        """For each lookup of a platform session: a superadmin removed since is one no longer."""
        if not mfa_enabled:
            return False
        try:
            flags = await self.superadmins.flags(user_id)
        except httpx.HTTPError as exc:
            raise Unavailable("the platform's registry did not answer") from exc
        return flags.superadmin


class PlatformHost:
    """On the superadmin hostname: the tailnet guard, then only the sign-in's paths."""

    def __init__(self, app: ASGIApp, platform: Platform | None) -> None:
        self.app = app
        self.platform = platform

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or self.platform is None:
            await self.app(scope, receive, send)
            return
        request = Request(scope)
        if not self.platform.on_host(request):
            await self.app(scope, receive, send)
            return
        path = scope["path"]
        if not ip_in_cidrs(caller_ip(request), self.platform.tailnet):
            refused = NotOnTailnet("the superadmin hostname answers only on the tailnet")
            await _error(refused)(scope, receive, send)
        elif path == "/":
            await RedirectResponse(f"{BASE}/sign-in", status_code=303)(scope, receive, send)
        elif serves(path):
            await self.app(scope, receive, send)
        else:
            await _error(KitError("Not found.", status=404, code="not_found"))(scope, receive, send)


def _error(exc: KitError) -> JSONResponse:
    return JSONResponse(error_body(exc.code, exc.message), status_code=exc.status)
