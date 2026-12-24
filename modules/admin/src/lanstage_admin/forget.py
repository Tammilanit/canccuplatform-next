"""A deleted event or person leaves admin (#1529; contracts/admin.md, Deleted events and people;
contracts/tenants.md, Deleting a tenant and Deleting a user).

Every admin container handles both events to the end. All of it can run again: a second run finds
nothing left to change, and the bus runs a handler that failed (say, tenants did not answer the
list of events) again."""

from __future__ import annotations

import asyncio
import shutil
from collections.abc import Awaitable, Callable
from pathlib import Path

import asyncpg
import httpx
from lanstage_kit import Event, ServiceIdentity, is_tenant_id, tenant_files_dir, tenant_scope

from . import profile_copies
from .alert_facts import Forgets, on_tenants_event
from .auth import Auth
from .forget_db import PgForget

EveryEvent = Callable[[], Awaitable[list[str]]]


def every_event(tenants_url: str, identity: ServiceIdentity, http: httpx.AsyncClient) -> EveryEvent:
    """`GET /internal/tenants/tenants?status=any`: every event that may name a person, archived
    and draft ones too. Raises when tenants does not answer, so the bus tries again."""

    async def read() -> list[str]:
        response = await http.get(
            tenants_url.rstrip("/") + "/internal/tenants/tenants",
            params={"status": "any"},
            headers=identity.headers("tenants"),
        )
        response.raise_for_status()
        return [str(t["tenant_id"]) for t in response.json()["tenants"]]

    return read


class Forget:
    def __init__(
        self,
        pool: asyncpg.Pool,
        alerts: Forgets,
        fixes: Forgets,
        auth: Auth,
        forget_sessions: Callable[[str], None],
        files_root: Path,
        events: EveryEvent,
    ) -> None:
        """`forget_sessions`: this container's rights cache drops a person's cached sessions."""
        self.rows = PgForget(pool)
        self.alerts = alerts
        self.fixes = fixes
        self.auth = auth
        self.forget_sessions = forget_sessions
        self.files_root = files_root
        self.events = events

    async def on_tenants_event(self, event: Event) -> Event | None:
        """The `admin.rights.changed` a deleted person's forgetting emitted, which drops every
        other module's cached answer; None for anything else."""
        if event.type == "tenants.tenant.deleted":
            tenant = event.data.get("tenant_id")
            # The id names a folder that is deleted: nothing else may reach that far.
            if isinstance(tenant, str) and is_tenant_id(tenant):
                await on_tenants_event(event, self.alerts)
                await on_tenants_event(event, self.fixes)
                await self.rows.forget_tenant(tenant)
                await asyncio.to_thread(self._delete_files, tenant)
        elif event.type == "tenants.user.deleted":
            person = event.data.get("user_id")
            if isinstance(person, str) and person:
                # The account and sessions first, with this container's cached answers for them,
                # so a person still signed in can't write their id back into rows already
                # cleared; with the platform's rows, before tenants is asked, so they go even
                # when tenants does not answer (#1538, #1545).
                said = await self.auth.forget(person)
                self.forget_sessions(person)
                try:
                    await self.rows.forget_person(person, [])
                    tenants = [t for t in await self.events() if is_tenant_id(t)]
                    await self.rows.forget_person(person, tenants, platform=False)
                    await asyncio.to_thread(self._forget_in_files, person, tenants)
                finally:
                    # Again at the end: a session lookup that read the row before the delete
                    # committed may answer after the first drop and be cached for 30 s (#1569).
                    self.forget_sessions(person)
                return said
        return None

    def _delete_files(self, tenant: str) -> None:
        """`<files>/<tenant>/admin`: the event folder, the copies, the checked uploads."""
        with tenant_scope(tenant):
            folder = Path(tenant_files_dir("admin", str(self.files_root)))
        if folder.exists():
            shutil.rmtree(folder)

    def _forget_in_files(self, person: str, tenants: list[str]) -> None:
        for tenant in tenants:
            with tenant_scope(tenant):
                folder = Path(tenant_files_dir("admin", str(self.files_root)))
            profile_copies.forget_person(folder / profile_copies.FOLDER, person)
