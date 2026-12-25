"""What the control center and the crew desk read from the other parts (#744), as admin's service:
the agenda's items (contracts/agenda.md, Reading: For modules) and each part's one small status for
its tile (`GET /internal/<module>/status`, each in its own contract; Notify's also counts the
arrivals the People tile shows), and while the event is a draft each part's readiness (#1599).

Every read goes out at once and waits a short while at most: a part that does not answer, refuses
or answers nonsense reads None, and its tile says "No answer" (the brief's E2). A page never waits
for one part, nor fails for one.
"""

from __future__ import annotations

import asyncio
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

import httpx
from lanstage_kit import ServiceIdentity

# Every part read; `LANSTAGE_<PART>_URL` names each (main.py). The agenda's read is its items.
PARTS = (
    "agenda",
    "screen",
    "pizza",
    "tournament",
    "moments",
    "notify",
    "games",
    "bot",
    "theming",
    "tenants",
)
STATUS_PARTS = ("screen", "pizza", "tournament", "moments", "notify", "games", "bot")
WAIT_S = 2.0


@dataclass(frozen=True)
class Reads:
    """What the parts answered; None for each that did not."""

    items: list[dict[str, Any]] | None
    status: Mapping[str, dict[str, Any] | None] = field(default_factory=dict)


class PartsApi:
    def __init__(
        self,
        urls: Mapping[str, str],
        http: httpx.AsyncClient,
        identity: ServiceIdentity,
        wait_s: float = WAIT_S,
    ) -> None:
        self.urls = {k: v.rstrip("/") for k, v in urls.items() if v}
        self.http = http
        self.identity = identity
        self.wait_s = wait_s

    async def _get(self, part: str, path: str, **params: str) -> dict[str, Any] | None:
        url = self.urls.get(part)
        if url is None:
            return None
        try:
            response = await asyncio.wait_for(
                self.http.get(
                    f"{url}{path}",
                    params=params,
                    headers=self.identity.headers(part),
                    timeout=self.wait_s,
                ),
                self.wait_s,
            )
            answer = response.json() if response.is_success else None
        except (httpx.HTTPError, ValueError, TimeoutError):
            return None
        return answer if isinstance(answer, dict) else None

    async def items(self, tenant: str) -> list[dict[str, Any]] | None:
        found = await self._get("agenda", "/internal/agenda/items", tenant_id=tenant)
        items = found.get("items") if found else None
        if not isinstance(items, list):
            return None
        return [i for i in items if isinstance(i, dict)]

    async def status(self, part: str, tenant: str) -> dict[str, Any] | None:
        return await self._get(part, f"/internal/{part}/status", tenant_id=tenant)

    async def readiness(self, part: str, tenant: str) -> dict[str, Any] | None:
        """ "Before the doors open" (#1599): the part's checks, read by ready_reads.py."""
        return await self._get(part, f"/internal/{part}/readiness", tenant_id=tenant)

    async def read(self, tenant: str) -> Reads:
        items, *status = await asyncio.gather(
            self.items(tenant), *(self.status(p, tenant) for p in STATUS_PARTS)
        )
        return Reads(items, dict(zip(STATUS_PARTS, status, strict=True)))
