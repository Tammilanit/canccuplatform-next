"""The event's screen zones by name, for the item and template forms' zone picker (#1698): Screen's
internal zone list (contracts/screen.md, Internal, `GET /internal/screen/zones`), read as agenda's
service for the event in scope. A form never waits long on it: Screen down is None, and the form
then keeps the item's zone as it is."""

from __future__ import annotations

from collections.abc import Awaitable, Callable

import httpx
from lanstage_kit import ServiceIdentity
from lanstage_kit.tenant import current_tenant

ZoneList = list[tuple[str, str]]
"""(key, name) of each zone, in Screen's order (by key)."""
Zones = Callable[[], Awaitable[ZoneList | None]]
SCREEN_WAIT_S = 2.0


async def no_zones() -> ZoneList | None:
    """Before main.py wires Screen in (and in tests that do not need it): nothing to pick from."""
    return None


class ScreenZones:
    def __init__(self, url: str, http: httpx.AsyncClient, identity: ServiceIdentity) -> None:
        self.url = url.rstrip("/")
        self.http = http
        self.identity = identity

    async def __call__(self) -> ZoneList | None:
        tenant = current_tenant()
        if tenant is None:
            return None
        try:
            response = await self.http.get(
                f"{self.url}/internal/screen/zones",
                params={"tenant_id": tenant},
                headers=self.identity.headers("screen"),
                timeout=SCREEN_WAIT_S,
            )
            if not response.is_success:
                return None
            return [(str(z["key"]), str(z["name"])) for z in response.json()["zones"]]
        except httpx.HTTPError, ValueError, KeyError, TypeError:
            return None
