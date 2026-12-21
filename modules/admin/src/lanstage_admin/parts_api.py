"""What the control center and the crew desk read from the other parts (#744), as admin's service:
the agenda's items (contracts/agenda.md, Reading: For modules), each part's one small status for
its tile (`GET /internal/<module>/status`, each in its own contract) and Notify's count of arrival
check-ins (contracts/notify.md, The count).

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

# The parts with a status read for their tile, and the agenda and Notify, which have reads of
# their own; `LANSTAGE_<PART>_URL` names each (main.py).
PARTS = ("agenda", "screen", "pizza", "tournament", "moments", "notify")
STATUS_PARTS = ("screen", "pizza", "tournament", "moments", "notify")
WAIT_S = 2.0


@dataclass(frozen=True)
class Reads:
    """What the parts answered; None for each that did not."""

    items: list[dict[str, Any]] | None
    status: Mapping[str, dict[str, Any] | None] = field(default_factory=dict)
    checked_in: int | None = None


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

    async def checked_in(self, tenant: str) -> int | None:
        found = await self._get(
            "notify", "/internal/notify/check-ins/count", tenant_id=tenant, purpose="arrival"
        )
        count = found.get("count") if found else None
        return count if isinstance(count, int) else None

    async def read(self, tenant: str) -> Reads:
        items, checked_in, *status = await asyncio.gather(
            self.items(tenant),
            self.checked_in(tenant),
            *(self.status(p, tenant) for p in STATUS_PARTS),
        )
        return Reads(items, dict(zip(STATUS_PARTS, status, strict=True)), checked_in)
