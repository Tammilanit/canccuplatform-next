"""A message's attachment, fetched for a command ("Send to the screen"). Only from Discord's own
file hosts, over https, and only as large as Screen takes a photo: the URL comes inside the
interaction, and a fetch to anywhere else would let a message point the bot into the stack's
network."""

from __future__ import annotations

from typing import Any
from urllib.parse import urlsplit

import httpx

from .framework import Refused, Unreachable

HOSTS = ("cdn.discordapp.com", "media.discordapp.net")
MAX_BYTES = 20 * 1024 * 1024


def is_picture(attachment: dict[str, Any]) -> bool:
    return str(attachment.get("content_type") or "").startswith("image/")


async def download(
    http: httpx.AsyncClient, attachment: dict[str, Any], max_bytes: int = MAX_BYTES
) -> bytes:
    """The file's bytes; `Refused("file_too_large")` over the limit, `Unreachable` when the host
    does not give it."""
    url = str(attachment.get("url") or "")
    parts = urlsplit(url)
    if parts.scheme != "https" or (parts.hostname or "") not in HOSTS:
        raise Refused("media_unsupported")
    if int(attachment.get("size") or 0) > max_bytes:
        raise Refused("file_too_large")
    # Streamed, so a file larger than its stated size stops at the limit, not in memory.
    try:
        async with http.stream("GET", url, follow_redirects=False) as response:
            if response.status_code != 200:
                raise Unreachable()
            got = bytearray()
            async for chunk in response.aiter_bytes():
                got.extend(chunk)
                if len(got) > max_bytes:
                    raise Refused("file_too_large")
    except httpx.HTTPError as exc:
        raise Unreachable() from exc
    return bytes(got)
