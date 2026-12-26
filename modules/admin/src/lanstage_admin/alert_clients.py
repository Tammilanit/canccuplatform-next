"""What the alert engine reads from other modules, as admin's service identity: the live events
and an event's storage from tenants, the event's quiet hours from the agenda (D9: events first,
these reads for what no event carries). A part that does not answer leaves the last answer."""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

import httpx
from lanstage_kit import ServiceIdentity

from .alert_window import quiet_now
from .ready_reminders import Draft

log = logging.getLogger("lanstage.admin")
LIVE_FOR = timedelta(seconds=30)
QUIET_FOR = timedelta(seconds=60)


@dataclass(frozen=True)
class LiveEvent:
    tenant_id: str
    name: str
    ends_at: datetime | None


def _time(value: Any) -> datetime | None:
    try:
        return datetime.fromisoformat(value) if isinstance(value, str) else None
    except ValueError:
        return None


class OtherParts:
    """`GET /internal/tenants/tenants?status=live`, `GET /internal/tenants/storage` and
    `GET /internal/agenda/items`, each cached briefly: the engine asks every 10 seconds."""

    def __init__(
        self,
        tenants_url: str,
        agenda_url: str,
        identity: ServiceIdentity,
        http: httpx.AsyncClient,
        clock: Callable[[], datetime],
    ) -> None:
        self.tenants_url = tenants_url.rstrip("/")
        self.agenda_url = agenda_url.rstrip("/")
        self.identity = identity
        self.http = http
        self.clock = clock
        self._live: tuple[datetime, dict[str, LiveEvent]] | None = None
        self._quiet: dict[str, tuple[datetime, bool]] = {}

    async def live(self) -> dict[str, LiveEvent]:
        now = self.clock()
        if self._live and now - self._live[0] < LIVE_FOR:
            return self._live[1]
        try:
            response = await self.http.get(
                f"{self.tenants_url}/internal/tenants/tenants",
                params={"status": "live"},
                headers=self.identity.headers("tenants"),
            )
            response.raise_for_status()
            found = {
                str(t["tenant_id"]): LiveEvent(
                    str(t["tenant_id"]), str(t.get("name") or ""), _time(t.get("ends_at"))
                )
                for t in response.json()["tenants"]
            }
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
            log.warning("live events unread (%s): the last answer stands", type(exc).__name__)
            return self._live[1] if self._live else {}
        self._live = (now, found)
        return found

    async def drafts(self) -> list[Draft]:
        """The draft events, each with its doors' time and zone, for the reminders before the
        doors open (#1602); none while tenants does not answer, so nothing is sent then."""
        try:
            response = await self.http.get(
                f"{self.tenants_url}/internal/tenants/tenants",
                params={"status": "draft"},
                headers=self.identity.headers("tenants"),
            )
            response.raise_for_status()
            return [
                Draft(
                    str(t["tenant_id"]), _time(t.get("starts_at")), str(t.get("time_zone") or "UTC")
                )
                for t in response.json()["tenants"]
            ]
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
            log.warning("draft events unread (%s): no reminder this round", type(exc).__name__)
            return []

    async def quiet(self, tenant: str) -> bool:
        now = self.clock()
        held = self._quiet.get(tenant)
        if held and now - held[0] < QUIET_FOR:
            return held[1]
        try:
            response = await self.http.get(
                f"{self.agenda_url}/internal/agenda/items",
                params={"tenant_id": tenant},
                headers=self.identity.headers("agenda"),
            )
            response.raise_for_status()
            quiet = quiet_now(response.json()["items"], now)
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
            log.warning("quiet hours unread (%s)", type(exc).__name__, extra={"tenant": tenant})
            return held[1] if held else False
        self._quiet[tenant] = (now, quiet)
        return quiet

    async def storage(self, tenant: str) -> tuple[int, int] | None:
        """(used, quota) bytes, or None when tenants does not answer."""
        try:
            response = await self.http.get(
                f"{self.tenants_url}/internal/tenants/storage",
                params={"tenant_id": tenant},
                headers=self.identity.headers("tenants"),
            )
            response.raise_for_status()
            body = response.json()
            return int(body["used_bytes"]), int(body["quota_bytes"])
        except (httpx.HTTPError, ValueError, KeyError, TypeError):
            return None


class TenantsAudit:
    """`POST /internal/tenants/audit` (contracts/tenants.md, Audit log; O4): who acked, muted or
    changed the alert settings, in the event's log, or the platform's for platform incidents."""

    def __init__(self, tenants_url: str, identity: ServiceIdentity, http: httpx.AsyncClient):
        self.url = tenants_url.rstrip("/") + "/internal/tenants/audit"
        self.identity = identity
        self.http = http

    async def __call__(
        self,
        tenant: str | None,
        actor: str,
        action: str,
        target: str,
        changes: dict[str, Any],
    ) -> None:
        body = {
            "tenant_id": tenant,
            "module": "admin",
            "actor_user_id": actor,
            "action": action,
            "target": {"type": action.split(".")[1], "id": target},
            "changes": changes,
        }
        response = await self.http.post(
            self.url, json=body, headers=self.identity.headers("tenants")
        )
        response.raise_for_status()
