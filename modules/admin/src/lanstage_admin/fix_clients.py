"""What admin's fixes call, as admin's service identity (#1304, contracts/admin.md, Fixes): the
ops sidecar (a part's state, restart and last lines, contracts/ops.md), Screen's Reload and
Identify, the bot's Reconnect, and the guard's reads of what runs live (Moments' on-air read, the
tournament's screens read). A module that does not answer is a clear error, never a guess."""

from __future__ import annotations

from typing import Any

import httpx
from lanstage_kit import KitError, ServiceIdentity

RESTART_TIMEOUT_S = 40.0  # the sidecar gives a part 10 s to stop, then waits for it to start


class FixFailed(KitError):
    """The other end did not do it; `code` says which, without its internals."""

    status = 503


def _refused(module: str, response: httpx.Response) -> KitError:
    try:
        error = response.json()["error"]
        code, message = str(error["code"]), str(error["message"])
    except (ValueError, KeyError, TypeError):
        code, message = f"{module}_unavailable", f"{module} did not answer"
    if response.status_code >= 500:
        return FixFailed(message, code=code)
    return KitError(message, status=response.status_code, code=code)


class FixClients:
    def __init__(
        self,
        urls: dict[str, str],
        identity: ServiceIdentity,
        http: httpx.AsyncClient,
    ) -> None:
        """`urls`: ops, screen, bot, moments, tournament; a module without one is not there."""
        self.urls = {k: v.rstrip("/") for k, v in urls.items() if v}
        self.identity = identity
        self.http = http

    def has(self, module: str) -> bool:
        return module in self.urls

    async def _call(
        self,
        module: str,
        method: str,
        path: str,
        *,
        tenant: str | None = None,
        body: dict[str, Any] | None = None,
        wait_s: float = 5.0,
    ) -> Any:
        if module not in self.urls:
            raise FixFailed(f"{module} is not part of this stack", code=f"{module}_unavailable")
        try:
            response = await self.http.request(
                method,
                f"{self.urls[module]}{path}",
                params={"tenant_id": tenant} if tenant else None,
                json=body,
                headers=self.identity.headers(module),
                timeout=wait_s,
            )
        except httpx.HTTPError as exc:
            raise FixFailed(f"{module} did not answer", code=f"{module}_unavailable") from exc
        if response.status_code >= 400:
            raise _refused(module, response)
        try:
            return response.json() if response.content else None
        except ValueError as exc:
            # A 200 from something in the way (a proxy's page) is no answer either.
            raise FixFailed(f"{module} did not answer", code=f"{module}_unavailable") from exc

    async def part(self, part: str) -> dict[str, Any]:
        found: dict[str, Any] = await self._call("ops", "GET", f"/internal/ops/parts/{part}")
        return found

    async def restart(self, part: str) -> dict[str, Any]:
        path = f"/internal/ops/parts/{part}/restart"
        done: dict[str, Any] = await self._call("ops", "POST", path, wait_s=RESTART_TIMEOUT_S)
        return done

    async def logs(self, part: str, lines: int = 200) -> list[dict[str, Any]]:
        path = f"/internal/ops/parts/{part}/logs?lines={lines}"
        found: list[dict[str, Any]] = (await self._call("ops", "GET", path))["lines"]
        return found

    async def screen_command(
        self, tenant: str, device: str, command: str, actor: str | None
    ) -> None:
        path = f"/internal/screen/devices/{device}/commands"
        body = {"command": command, "actor_user_id": actor}
        await self._call("screen", "POST", path, tenant=tenant, body=body)

    async def reconnect(self, tenant: str) -> None:
        await self._call("bot", "POST", "/internal/bot/client/reconnect", tenant=tenant, body={})

    async def on_air(self, tenant: str, down: str | None = None) -> list[str]:
        """What a restart could drop on the event's screens now, in words. `down`: the part an
        automatic restart brings back (fix_guard.live_work); it is still read, since "down" is
        only a missed health probe, and only its failure to answer counts as nothing."""
        running: list[str] = []
        moments = await self._read("moments", "/internal/moments/on-air", tenant, down)
        if moments.get("emergency"):
            running.append(f"an emergency: {moments['emergency'].get('title') or 'on air'}")
        for t in moments.get("takeovers") or []:
            running.append(f"a takeover: {t.get('title') or t.get('class')}")
        screen = await self._read("tournament", "/internal/tournament/screen", tenant, down)
        phase = screen.get("phase")
        if phase:
            session = phase.get("session") or {}
            cup = (session.get("tournament") or {}).get("name")
            what = " · ".join(str(x) for x in (cup, session.get("name")) if x) or "a session"
            running.append(f"a tournament session on the screens: {what} ({phase.get('kind')})")
        return running

    async def _read(self, module: str, path: str, tenant: str, down: str | None) -> dict[str, Any]:
        try:
            # Checked before any `or {}`: a falsy body ([], null) is no answer either, not
            # "nothing on air", or the guard would fail open.
            found = await self._call(module, "GET", path, tenant=tenant)
            if not isinstance(found, dict):
                raise FixFailed(f"{module} did not answer", code=f"{module}_unavailable")
        except KitError:
            if module != down:
                raise
            return {}
        return found
