"""The event's alert webhook as admin keeps it (#1303; D6 of the step 10 plan): a Discord webhook
URL sealed with the kit's secrets for its event, with its last four characters, who set it and
when; and the platform's, `LANSTAGE_PLATFORM_ALERT_WEBHOOK`, which `setup/install` asks for."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Protocol

from lanstage_kit.secrets import SecretBox

from .alert_store import Scope

WEBHOOK = re.compile(
    r"https://(?:ptb\.|canary\.)?discord(?:app)?\.com/api(?:/v\d+)?/webhooks/\d{17,20}/[\w-]{20,100}"
)


def aad(tenant: str) -> str:
    """The seal binds the secret to its event: one event's sealed URL opens nowhere else."""
    return f"admin:alert_webhook:{tenant}"


@dataclass(frozen=True)
class Kept:
    sealed: str
    last4: str
    set_by: str | None  # None once that person was deleted (#1529)
    set_at: datetime


class WebhookStore(Protocol):
    async def get(self, tenant: str) -> Kept | None: ...

    async def put(self, tenant: str, kept: Kept) -> None: ...

    async def clear(self, tenant: str) -> None: ...


@dataclass
class MemoryWebhookStore:
    rows: dict[str, Kept] = field(default_factory=dict)

    async def get(self, tenant: str) -> Kept | None:
        return self.rows.get(tenant)

    async def put(self, tenant: str, kept: Kept) -> None:
        self.rows[tenant] = kept

    async def clear(self, tenant: str) -> None:
        self.rows.pop(tenant, None)


@dataclass
class Webhooks:
    store: WebhookStore
    box: SecretBox | None
    """None: this stack has no secrets key, so no webhook is kept (503 on a set)."""
    platform_url: str | None = None
    """`LANSTAGE_PLATFORM_ALERT_WEBHOOK`, the platform's, set by `setup/install`."""

    async def url_of(self, scope: Scope) -> str | None:
        if scope is None:
            return self.platform_url or None
        kept = await self.store.get(scope)
        if kept is None or self.box is None:
            return None
        return self.box.open_text(kept.sealed, aad(scope))


def status(kept: Kept | None) -> dict[str, Any]:
    if kept is None:
        return {"set": False, "last4": None, "set_by": None, "set_at": None}
    return {
        "set": True,
        "last4": kept.last4,
        "set_by": kept.set_by,
        "set_at": kept.set_at.isoformat(),
    }
