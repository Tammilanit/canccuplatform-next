"""The bot's calls to an event's mini tourney (contracts/finals.md, The connection): the address
guard of the event storage target (contracts/tenants.md, Event storage) and the two reads.

The address an event admin types is an https origin on port 443 whose every address is public,
and not one of the platform's own hostnames; it is checked at every connection, not only at
save, and the request goes to the checked address with the name kept for TLS and `Host`, so a
name that answers a public address at save and `10.0.0.5` later is refused then. Redirects are
not followed. Nothing the app answers is passed on: its text never reaches a reply or a log.

On a dev version, the demo feed (`LANSTAGE_BOT_FINALS_FEED`, events/demo/finals-feed.json)
answers for `https://finals.demo.test` instead of the network (finals_feed.py)."""

from __future__ import annotations

import asyncio
import ipaddress
import socket
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

import httpx

Resolve = Callable[[str], Awaitable[list[str]]]
_CGNAT = ipaddress.ip_network("100.64.0.0/10")  # also Tailscale's addresses
MAX_ADDRESS = 200


class FinalsError(Exception):
    """A step of a call that failed: `step` (`address`, `resolve`, `connect`, `auth`,
    `answer`) and `code` (`blocked`, `unreachable`, `unauthorized`, `nonsense`)."""

    def __init__(self, step: str, code: str) -> None:
        super().__init__(f"{step}: {code}")
        self.step, self.code = step, code


def origin(value: Any) -> str | None:
    """The address as `https://host` (lower case, no default port), or None when it is not an
    https origin: no user, path, query or fragment."""
    if not isinstance(value, str) or not value.strip() or len(value) > MAX_ADDRESS:
        return None
    try:
        parts = urlsplit(value.strip())
        port = parts.port
    except ValueError:
        return None
    if parts.scheme != "https" or not parts.hostname or "@" in parts.netloc:
        return None
    if parts.path not in ("", "/") or parts.query or parts.fragment or port not in (None, 443):
        return None
    return f"https://{parts.hostname.lower()}"


async def resolve_host(host: str) -> list[str]:
    try:
        found = await asyncio.get_running_loop().getaddrinfo(host, None, type=socket.SOCK_STREAM)
    except OSError:
        return []
    return list(dict.fromkeys(str(info[4][0]) for info in found))


def public(address: str) -> bool:
    ip = ipaddress.ip_address(address)
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    if isinstance(ip, ipaddress.IPv4Address) and ip in _CGNAT:
        return False
    return ip.is_global and not (ip.is_multicast or ip.is_reserved or ip.is_unspecified)


@dataclass
class FinalsApp:
    http: httpx.AsyncClient
    """Never follows redirects."""
    resolve: Resolve = resolve_host
    own_host: Callable[[str], Awaitable[bool]] | None = None
    """Whether a name is one of the platform's own hostnames, asked at each call."""
    feed: Any = None
    """finals_feed.Feed on a dev version with the demo feed, else None."""
    timeout: float = 8.0

    async def _target(self, address: str) -> str:
        host = urlsplit(address).hostname or ""
        if self.own_host is not None and await self.own_host(host):
            raise FinalsError("resolve", "blocked")
        found = await self.resolve(host)
        if not found:
            raise FinalsError("resolve", "unreachable")
        if not all(public(a) for a in found):  # one private answer among public ones refuses
            raise FinalsError("resolve", "blocked")
        return found[0]

    async def get(self, address: str, key: str, path: str) -> Any:
        """The app's JSON answer to `GET {address}{path}` with the key as bearer."""
        if self.feed is not None and self.feed.serves(address):
            status, body = self.feed.answer(key, path)
        else:
            status, body = await self._get(address, key, path)
        if status in (401, 403):
            raise FinalsError("auth", "unauthorized")
        if status != 200:
            raise FinalsError("answer", "unreachable" if status >= 500 else "nonsense")
        return body

    async def _get(self, address: str, key: str, path: str) -> tuple[int, Any]:
        host = urlsplit(address).hostname or ""
        ip = await self._target(address)
        shown = f"[{ip}]" if ":" in ip else ip
        try:
            response = await self.http.get(
                f"https://{shown}{path}",
                headers={
                    "host": host,
                    "authorization": f"Bearer {key}",
                    "accept": "application/json",
                },
                extensions={"sni_hostname": host},
                timeout=self.timeout,
            )
        except httpx.HTTPError as exc:
            raise FinalsError("connect", "unreachable") from exc
        if response.status_code != 200:
            return response.status_code, None
        try:
            return 200, response.json()
        except ValueError as exc:
            raise FinalsError("answer", "nonsense") from exc

    async def test(self, address: str, key: str) -> dict[str, Any] | None:
        """The test before a save: the key opens the provider's status, and the seasons read is
        the app's. The newest season's answer, or None when it has none."""
        status = await self.get(address, key, "/api/provider/status")
        if not isinstance(status, dict) or "season" not in status:
            raise FinalsError("answer", "nonsense")
        return await self.read(address, key)

    async def read(self, address: str, key: str, also: str | None = None) -> dict[str, Any] | None:
        """The current season's answer: the newest one not finished or cancelled, else the
        newest. `also` (the season read last time, while it was open) is read instead while the
        app still lists it, so its end is seen too; the next read takes the newest."""
        seasons = await self.get(address, key, "/api/seasons")
        if not isinstance(seasons, list) or not all(
            isinstance(s, dict) and isinstance(s.get("id"), int) for s in seasons
        ):
            raise FinalsError("answer", "nonsense")
        if not seasons:
            return None
        open_ = [s for s in seasons if s.get("state") in ("register", "active")]
        newest = max(open_ or seasons, key=lambda s: int(s["id"]))
        ids = {str(s["id"]) for s in seasons}
        pick = also if also is not None and also in ids else str(newest["id"])
        answer = await self.get(address, key, f"/api/seasons/{pick}")
        if not isinstance(answer, dict):
            raise FinalsError("answer", "nonsense")
        return answer
