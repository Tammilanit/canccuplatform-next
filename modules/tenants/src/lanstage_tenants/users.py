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
from dataclasses import dataclass
from typing import Protocol

import httpx
from lanstage_kit import KitError, ServiceIdentity
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .deps import deps

log = logging.getLogger("lanstage.tenants")

# Wider than the contract's `UserId` (no `-`): admin issues `u_` and a UUID, and the read must
# answer for the ids the platform's sessions carry. #150 settles the pattern with the users.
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


class AdminUsers:
    """Admin's `GET /internal/admin/users/{user_id}`, which answers only this module."""

    def __init__(
        self, base_url: str, identity: ServiceIdentity, *, http: httpx.AsyncClient | None = None
    ) -> None:
        self._base = base_url.rstrip("/") + "/internal/admin/users/"
        self._identity = identity
        self._http = http or httpx.AsyncClient(timeout=5.0)

    async def get(self, user_id: str) -> AdminUser | None:
        response = await self._http.get(
            self._base + user_id, headers=self._identity.headers("admin")
        )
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
        if found.id != user_id or DISCORD_ID.fullmatch(found.discord_user_id) is None:
            raise httpx.DecodingError("admin's user answer is not a user", request=response.request)
        return found


async def user_internal(request: Request) -> Response:
    user_id = request.path_params["user_id"]
    if USER_ID.fullmatch(user_id) is None:
        raise KitError("no such user", status=404, code="not_found")
    try:
        found = await deps(request).users.get(user_id)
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


INTERNAL_ROUTES = [Route("/internal/tenants/users/{user_id}", user_internal, methods=["GET"])]
