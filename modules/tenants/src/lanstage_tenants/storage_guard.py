"""The address guard and Test connection for an event's bucket (plan #949 Task 3, Q1 B).

An event admin types the bucket's address, and this container then sends requests there with
the event's key. Without the guard that is a way into the Docker network (SSRF): `tenants:8080`,
Postgres, the cloud metadata address, a Tailscale peer. So a target an event admin set must be
https on 443 and every address its name resolves to must be public, checked at every connection
(not only at save), and the request goes to the very address that was checked: a name that
answers a public address at save and `10.0.0.5` later (DNS rebinding) is refused then. The
superadmin's targets (`set_by = 'platform'`) may be private: a MinIO at the venue.
"""

from __future__ import annotations

import asyncio
import hashlib
import ipaddress
import secrets
import socket
from collections.abc import Awaitable, Callable, Collection
from datetime import datetime
from typing import Any
from urllib.parse import urlsplit

import httpx

from . import s3

Resolve = Callable[[str], Awaitable[list[str]]]
"""A host name's addresses; [] when it has none."""

STEP_SECONDS = 10
_CGNAT = ipaddress.ip_network("100.64.0.0/10")  # also Tailscale's IPv4 range


async def resolve_host(host: str) -> list[str]:
    try:
        infos = await asyncio.get_running_loop().getaddrinfo(host, None, type=socket.SOCK_STREAM)
    except OSError:
        return []
    return list(dict.fromkeys(str(info[4][0]) for info in infos))


def _public(address: str) -> bool:
    try:
        ip: Any = ipaddress.ip_address(address.split("%", 1)[0])
    except ValueError:
        return False
    if ip.version == 6 and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    # is_global alone lets multicast through, so every kind is named.
    return bool(
        ip.is_global
        and not (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_unspecified
            or (ip.version == 4 and ip in _CGNAT)
        )
    )


async def check(
    target: s3.Target,
    *,
    set_by: str,
    resolve: Resolve,
    refused_hosts: Collection[str] = (),
) -> str:
    """The address to connect to, or `S3Error('blocked')` / `S3Error('unreachable')`."""
    url = urlsplit(target.endpoint)
    host = (url.hostname or "").lower()
    if not target.path_style:
        host = f"{target.bucket}.{host}"
    if set_by == "event":
        if url.scheme != "https" or url.port not in (None, 443):
            raise s3.S3Error("blocked")
        if host in refused_hosts or url.hostname in refused_hosts:
            raise s3.S3Error("blocked")
    addresses = await resolve(host)
    if not addresses:
        raise s3.S3Error("unreachable")
    if set_by == "event" and not all(_public(a) for a in addresses):
        # One private answer among public ones refuses the name: the next lookup may pick it.
        raise s3.S3Error("blocked")
    return addresses[0]


async def connection_test(
    client: httpx.AsyncClient,
    target: s3.Target,
    *,
    set_by: str,
    resolve: Resolve,
    refused_hosts: Collection[str],
    now: datetime,
) -> dict[str, Any]:
    """Test connection: PUT 16 bytes, HEAD them back, DELETE them. Answers `{"ok": true}` or the
    first step that failed and its code, never the bucket's own text. The PUT's ETag must be the
    MD5 of the bytes, as the mover checks every copy by it: a bucket that answers another (KMS
    encryption) would pass here and then never take a file."""
    step = "resolve"
    try:
        address = await check(target, set_by=set_by, resolve=resolve, refused_hosts=refused_hosts)
    except s3.S3Error as e:
        return {"ok": False, "step": step, "code": e.code}
    key = f"{target.prefix}lanstage-test/{secrets.token_hex(8)}.txt"
    data = secrets.token_bytes(16)

    async def body() -> Any:
        yield data

    failure: dict[str, Any] | None = None
    put_done = False
    try:
        step = "put"
        etag = await s3.put(
            client, target, key, body(), 16, now, address=address, wait=STEP_SECONDS
        )
        put_done = True
        step = "head"
        size = await s3.head(client, target, key, now, address=address, wait=STEP_SECONDS)
        if size != 16 or etag.lower() != hashlib.md5(data, usedforsecurity=False).hexdigest():
            raise s3.S3Error("integrity")
    except s3.S3Error as e:
        failure = {"ok": False, "step": step, "code": e.code}
    if put_done:
        # Deleted even when HEAD failed, so a test leaves nothing behind.
        try:
            await s3.delete(client, target, key, now, address=address, wait=STEP_SECONDS)
        except s3.S3Error as e:
            failure = failure or {"ok": False, "step": "delete", "code": e.code}
    return failure or {"ok": True}
