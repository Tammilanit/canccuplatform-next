"""A fake mini tourney behind the bot's real client (finals_app.FinalsApp): the app's three reads
with its bearer check, the stage it answers, and switches to fail, talk nonsense, or, per host,
drip an answer that never ends or send one too big."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

import httpx
from finals_build import stage

from lanstage_bot.finals_app import MAX_ANSWER, FinalsApp

PUBLIC = "1.1.1.1"
ADDRESS = "https://finals.example.org"
KEY = "finals-key"


@dataclass
class FakeApp:
    key: str = KEY
    answer: dict[str, Any] | None = field(default_factory=lambda: stage("signup"))
    down: bool = False
    nonsense: bool = False
    addresses: dict[str, list[str]] = field(default_factory=dict)
    stuck: dict[str, str] = field(default_factory=dict)
    """Host name → `drip` (a byte, then nothing, never ending) or `huge` (past MAX_ANSWER)."""
    seen: list[httpx.Request] = field(default_factory=list)

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.seen.append(request)
        if self.down:
            raise httpx.ConnectError("down")
        if request.headers.get("authorization") != f"Bearer {self.key}":
            return httpx.Response(401, json={"error": "Unauthorized"})
        how = self.stuck.get(request.headers.get("host", ""))
        if how is not None:
            return httpx.Response(200, content=drip() if how == "drip" else huge())
        if self.nonsense:
            return httpx.Response(200, text="<html>hello</html>")
        path = request.url.path
        season = None if self.answer is None else self.answer["season"]
        if path == "/api/provider/status":
            return httpx.Response(200, json={"season": season and {"id": str(season["id"])}})
        if path == "/api/seasons":
            return httpx.Response(200, json=[] if season is None else [season])
        if season is not None and path == f"/api/seasons/{season['id']}":
            return httpx.Response(200, json=self.answer)
        return httpx.Response(404, json={"error": "Season not found"})

    def client(self) -> FinalsApp:
        async def resolve(host: str) -> list[str]:
            return self.addresses.get(host, [PUBLIC])

        async def own_host(host: str) -> bool:
            return host.endswith(".example.test")

        http = httpx.AsyncClient(transport=httpx.MockTransport(self.handle))
        return FinalsApp(http, resolve=resolve, own_host=own_host, deadline=0.5)


async def drip() -> AsyncIterator[bytes]:
    yield b"["
    await asyncio.sleep(3600)
    yield b"]"


async def huge() -> AsyncIterator[bytes]:
    chunk = b" " * 65536
    for _ in range(MAX_ANSWER // len(chunk) + 1):
        yield chunk
    yield b"[]"
