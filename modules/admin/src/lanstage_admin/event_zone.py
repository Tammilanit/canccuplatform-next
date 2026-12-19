"""Admin's `timezone` setting is the event's own time zone (#891, contracts/admin.md, Settings).

The tenants module's event record holds it, and every module reads it there
(`TenantContext.time_zone`), so admin keeps no copy that could disagree: the settings answer, the
form and the profile show the record's zone, and saving another one changes the record through
the tenants API as the person, whose `tenants.tenant.changed` moves every module's cache.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from lanstage_kit import KitError
from starlette.requests import Request

from .event_owners import TenantsApi

MODULE, KEY = "admin", "timezone"


def without_zone(module: str, values: Mapping[str, Any]) -> dict[str, Any]:
    """What admin stores: never the zone (a copy saved before #891 is dropped on the next save)."""
    return {k: v for k, v in values.items() if module != MODULE or k != KEY}


def with_zone(module: str, values: Mapping[str, Any], zone: str | None) -> dict[str, Any]:
    """`values` as people and modules see them: admin's with the event record's zone."""
    shown = without_zone(module, values)
    return shown | {KEY: zone} if module == MODULE and zone is not None else shown


class EventZone:
    def __init__(self, tenants: TenantsApi | None) -> None:
        self.tenants = tenants

    async def read(self, request: Request) -> str:
        """The record as tenants answers now (a page drawn right after a save shows the saved
        zone); when tenants does not answer, the kit's TenantContext, cached up to 30 s."""
        answer = await self.tenants.read(request) if self.tenants else None
        zone = (answer or {}).get("time_zone")
        if isinstance(zone, str):
            return zone
        tenant = getattr(request.state, "tenant", None)
        return str(tenant["time_zone"]) if tenant else "UTC"

    async def save(self, request: Request, zone: str) -> None:
        """Changes the record's zone as the person; tenants decides the right
        (`tenants.event.write`) and refuses with its own status and code."""
        if self.tenants is None:
            raise KitError("tenants did not answer", status=503, code="tenants_unavailable")
        now = await self.tenants.call(request, "GET")
        if now.get("time_zone") == zone:
            return
        body = {"time_zone": zone, "revision": now.get("revision", 0)}
        await self.tenants.call(request, "PATCH", body)
