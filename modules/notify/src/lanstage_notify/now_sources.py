"""Now's reads of the other modules (#1557, D1 A, E2): what a zone's screens show
(`GET /api/screen/now`), the pizza orders, each module's `me/summary` cards (contracts/README.md,
Your own things) and the hot game (`GET /internal/games/surges/live`).

Each is read as the browser would read it, on the event's hostname with the person's cookie and
address, so every module judges the info-page mode and what this person may see itself; only the
hot game is read as a module, and it carries counts only. A module that does not answer is None,
and its box is left out, never the page.
"""

from __future__ import annotations

import logging
from collections.abc import Mapping
from typing import Any

import httpx
from lanstage_kit import ServiceIdentity

log = logging.getLogger("lanstage.notify")

CARD_FIELDS = ("key", "title")


class NowReader:
    def __init__(
        self,
        http: httpx.AsyncClient,
        identity: ServiceIdentity,
        urls: Mapping[str, str] | None = None,
    ) -> None:
        self.http = http
        self.identity = identity
        self.urls = dict(urls or {})

    def _base(self, module: str) -> str:
        return (self.urls.get(module) or f"http://{module}:8080").rstrip("/")

    @staticmethod
    def _as(host: str, cookie: str | None, client_ip: str | None) -> dict[str, str]:
        headers = {"host": host} | ({"cookie": cookie} if cookie else {})
        # The modules judge the info-page mode by the visitor's address, never notify's own.
        return headers | ({"x-forwarded-for": client_ip} if client_ip else {})

    async def _get(self, url: str, headers: dict[str, str], **params: str) -> httpx.Response | None:
        try:
            return await self.http.get(url, headers=headers, params=params)
        except httpx.HTTPError as exc:
            log.info("now: %s left out: %s", url, exc)
            return None

    @staticmethod
    def _json(response: httpx.Response | None) -> dict[str, Any] | None:
        if response is None or not response.is_success:
            return None
        try:
            body = response.json()
        except ValueError:
            return None
        return body if isinstance(body, dict) else None

    async def screen_now(
        self, host: str, cookie: str | None, client_ip: str | None, zone: str | None
    ) -> dict[str, Any] | None:
        """What the zone's screens show now; a zone that is gone reads as the event's first, as
        a code may outlive its zone."""
        url = f"{self._base('screen')}/api/screen/now"
        headers = self._as(host, cookie, client_ip)
        response = await self._get(url, headers, **({"zone": zone} if zone else {}))
        if zone and response is not None and response.status_code == 404:
            response = await self._get(url, headers)
        body = self._json(response)
        return body if body is not None and isinstance(body.get("zone"), dict) else None

    async def pizza_orders(
        self, host: str, cookie: str | None, client_ip: str | None
    ) -> list[dict[str, Any]] | None:
        url = f"{self._base('pizza')}/api/pizza/orders"
        body = self._json(await self._get(url, self._as(host, cookie, client_ip)))
        orders = body.get("orders") if body is not None else None
        return [o for o in orders if isinstance(o, dict)] if isinstance(orders, list) else None

    async def summary(
        self, module: str, host: str, cookie: str, lang: str
    ) -> list[dict[str, Any]] | None:
        """The module's cards for this person, in `lang`, the language Now speaks to them; a
        refusal (signed out, not a member) is none. None: the module did not answer."""
        url = f"{self._base(module)}/api/{module}/me/summary"
        response = await self._get(url, self._as(host, cookie, None), lang=lang)
        if response is not None and response.status_code in (401, 403):
            return []
        body = self._json(response)
        cards = body.get("cards") if body is not None else None
        if not isinstance(cards, list):
            return None
        return [
            c
            for c in cards
            if isinstance(c, dict) and all(isinstance(c.get(f), str) for f in CARD_FIELDS)
        ]

    async def hot_game(self, tenant_id: str) -> dict[str, Any] | None:
        """The newest surge on now, or None. A module's read: Now has already let the visitor in."""
        url = f"{self._base('games')}/internal/games/surges/live"
        response = await self._get(url, self.identity.headers("games"), tenant_id=tenant_id)
        body = self._json(response)
        surges = body.get("surges") if body is not None else None
        if not isinstance(surges, list):
            return None
        return next(
            (s for s in surges if isinstance(s, dict) and isinstance(s.get("game"), dict)), None
        )
