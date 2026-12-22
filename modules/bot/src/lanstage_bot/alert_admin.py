"""Admin's side of alerts in Discord (#1303; contracts/admin.md, Delivery and The platform guild):
the bot claims each alert before it posts or edits, so the webhook fallback never sends it too,
and gives back one Discord refuses for good; in the platform guild it asks admin for the stack's
status and acks or mutes a platform incident for a superadmin, with its service identity and the
bot-admin key."""

from __future__ import annotations

from typing import Any

import httpx
from lanstage_kit import ServiceIdentity

from .acting import BOT_ADMIN_HEADER, _code, unreachable
from .framework import NeedsSignIn, Refused

DELIVERIES = "/internal/admin/alerts/deliveries"


class AlertAdmin:
    def __init__(
        self,
        admin_url: str,
        identity: ServiceIdentity,
        bot_admin_key: bytes | None,
        http: httpx.AsyncClient,
    ) -> None:
        self._admin = admin_url.rstrip("/")
        self._identity = identity
        self._key = bot_admin_key
        self._http = http

    def _headers(self) -> dict[str, str]:
        headers = self._identity.headers("admin")
        if self._key is not None:
            headers[BOT_ADMIN_HEADER] = self._key.decode()
        return headers

    async def _call(self, method: str, path: str, **request: Any) -> httpx.Response:
        try:
            return await self._http.request(
                method, f"{self._admin}{path}", headers=self._headers(), **request
            )
        except httpx.HTTPError as exc:
            raise unreachable("admin", path, type(exc).__name__) from exc

    @staticmethod
    def _params(scope: str | None) -> dict[str, str]:
        return {} if scope is None else {"tenant_id": scope}

    async def claim(self, scope: str | None, event_id: str) -> bool:
        """True when the bot shows it; False when the webhook has it. Raises Unreachable."""
        path = f"{DELIVERIES}/{event_id}/claim"
        response = await self._call("POST", path, params=self._params(scope))
        if response.status_code != 200:
            raise unreachable("admin", path, f"HTTP {response.status_code}")
        return bool(response.json().get("claimed"))

    async def release(self, scope: str | None, event_id: str) -> None:
        """Discord refused it for good: the webhook may carry it. Raises Unreachable unless admin
        took it back: a release it missed would leave the delivery the bot's for good, never
        due for the webhook, so the sender keeps it queued and gives it back again."""
        path = f"{DELIVERIES}/{event_id}/release"
        response = await self._call("POST", path, params=self._params(scope))
        if response.status_code >= 300:
            raise unreachable("admin", path, f"HTTP {response.status_code}")

    async def platform(self, method: str, path: str, discord_user_id: str) -> Any:
        """A platform path for a superadmin: raises NeedsSignIn, Refused or Unreachable."""
        if method == "GET":
            response = await self._call(method, path, params={"discord_user_id": discord_user_id})
        else:
            response = await self._call(method, path, json={"discord_user_id": discord_user_id})
        if response.status_code >= 500:
            raise unreachable("admin", path, f"HTTP {response.status_code}")
        if response.status_code >= 400:
            code, _ = _code(response)
            if code == "no_account":
                raise NeedsSignIn()
            raise Refused(code)
        return response.json()
