"""`GET /internal/tenants/users/{user_id}` (contracts/tenants.md, Users, roles and
membership) before #150.

Users live in admin today, which holds the Discord id the sign-in verified; this module has no
users of its own yet (its `users` table holds superadmins and events' first admins, #1616). So
the read answers the contract's `UserInternal` from admin's internal user read, through one seam
(`UserSource`): #150 replaces the seam with this module's own users and identities and the
contract stays as it is. Every module that needs a Discord id (the bot's bind check, Notify's
DMs, Pizza's events) reads it here, never from admin (#879)."""

from __future__ import annotations

import logging
import re
from collections.abc import Awaitable
from dataclasses import dataclass
from typing import Protocol

import httpx
from lanstage_kit import KitError, ServiceForbidden, ServiceIdentity
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .deps import deps

log = logging.getLogger("lanstage.tenants")

# The contract's `UserId` (tests/test_contract_user_id.py holds the two together): admin issues
# `u_` and a UUID, and the read must answer for the ids the platform's sessions carry.
USER_ID = re.compile(r"u_[A-Za-z0-9-]{1,64}")
DISCORD_ID = re.compile(r"[0-9]{1,20}")

# The contract's defaults (contracts/tenants.md, Privacy and retention): no path sets the flags
# before #150, so every user holds them. No flag hides a name: names are public (0034).
DEFAULT_PRIVACY = {"memories_opt_in": False}


# The organiser pages' looks (#1600, contracts/tenants.md): admin keeps each person's with them.
LOOKS = ("device", "dark", "light", "contrast")


@dataclass(frozen=True)
class AdminUser:
    id: str
    name: str
    discord_user_id: str
    look: str | None = None


class UserSource(Protocol):
    async def get(self, user_id: str) -> AdminUser | None:
        """The user, None when there is none; raises when the source does not answer."""

    async def by_discord(self, discord_user_id: str) -> AdminUser | None:
        """The user who signed in with this Discord account, None when nobody did; raises when
        the source does not answer."""


class AdminUsers:
    """Admin's `GET /internal/admin/users/{user_id}`, which answers only this module."""

    def __init__(
        self, base_url: str, identity: ServiceIdentity, *, http: httpx.AsyncClient | None = None
    ) -> None:
        self._base = base_url.rstrip("/") + "/internal/admin/users/"
        self._identity = identity
        self._http = http or httpx.AsyncClient(timeout=5.0)

    async def get(self, user_id: str) -> AdminUser | None:
        found = await self._read(user_id)
        if found is not None and found.id != user_id:
            raise httpx.DecodingError("admin's user answer is another user")
        return found

    async def by_discord(self, discord_user_id: str) -> AdminUser | None:
        found = await self._read(f"by-discord/{discord_user_id}")
        # The bot tells this user about a Finals match: another account's user is no answer.
        if found is not None and found.discord_user_id != discord_user_id:
            raise httpx.DecodingError("admin's user answer is another account's")
        return found

    async def _read(self, path: str) -> AdminUser | None:
        response = await self._http.get(self._base + path, headers=self._identity.headers("admin"))
        if response.status_code == 404:
            return None
        response.raise_for_status()
        # A body that is not a JSON object is no answer either: the route then says 503, never 500.
        try:
            body = response.json()
        except ValueError as exc:
            raise httpx.DecodingError(
                "admin's user answer is not JSON", request=response.request
            ) from exc
        if not isinstance(body, dict):
            raise httpx.DecodingError("admin's user answer is not a user", request=response.request)
        look = body.get("look")
        found = AdminUser(
            str(body.get("id", "")),
            str(body.get("name", "")),
            str(body.get("discord_user_id", "")),
            look if look in LOOKS else None,
        )
        # A bind trusts this id, so an answer that is not one is an error, never a user.
        if (
            USER_ID.fullmatch(found.id) is None
            or DISCORD_ID.fullmatch(found.discord_user_id) is None
        ):
            raise httpx.DecodingError("admin's user answer is not a user", request=response.request)
        return found


async def user_internal(request: Request) -> Response:
    user_id = request.path_params["user_id"]
    if USER_ID.fullmatch(user_id) is None:
        raise KitError("no such user", status=404, code="not_found")
    return await _answer(deps(request).users.get(user_id))


async def user_by_discord(request: Request) -> Response:
    """Whether a Discord account has signed in to the platform is the bot's to know alone: it
    tells a Finals player through Notify or by a Discord message (contracts/bot.md, Finals)."""
    if request.state.service != "bot":
        raise ServiceForbidden(f"module {request.state.service} may not look up Discord accounts")
    discord_user_id = request.path_params["discord_user_id"]
    if DISCORD_ID.fullmatch(discord_user_id) is None:
        raise KitError("no such user", status=404, code="not_found")
    return await _answer(deps(request).users.by_discord(discord_user_id))


async def _answer(reading: Awaitable[AdminUser | None]) -> Response:
    try:
        found = await reading
    except httpx.HTTPError as exc:
        log.warning("admin's user read failed: %s", type(exc).__name__)
        raise KitError("users are unavailable", status=503, code="unavailable") from exc
    if found is None:
        raise KitError("no such user", status=404, code="not_found")
    return JSONResponse(
        {
            "id": found.id,
            "name": found.name,
            "discord_user_id": found.discord_user_id,
            "privacy": DEFAULT_PRIVACY,
            "look": found.look,
        }
    )


INTERNAL_ROUTES = [
    # Before the user id's route, which would take `by-discord` for an id.
    Route("/internal/tenants/users/by-discord/{discord_user_id}", user_by_discord, methods=["GET"]),
    Route("/internal/tenants/users/{user_id}", user_internal, methods=["GET"]),
]
