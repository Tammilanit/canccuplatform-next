"""A fake mini tourney behind the bot's real client (finals_app.FinalsApp): the app's three reads
with its bearer check, the stage it answers, and switches to fail, talk nonsense, or, per host,
drip an answer that never ends or send one too big; and its provider API for `/finals` (sign-up,
the entry by Discord id, withdraw, the page link) as the app's src/provider.js answers it."""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any

import httpx
from finals_build import stage

from lanstage_bot.finals_app import MAX_ANSWER, FinalsApp

PUBLIC = "1.1.1.1"
ADDRESS = "https://finals.example.org"
KEY = "finals-key"
LINK = f"{ADDRESS}/#d=link-token"
MOST = 36
"""The app takes at most its largest format's players, 12 teams of three, reserves included."""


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
    status: dict[str, Any] | None = None
    """The provider status's season; None: the bare one the connection's test reads."""
    entries: dict[str, dict[str, Any]] = field(default_factory=dict)
    """Sign-ups by Discord id: `id`, `name`, `team_id`."""
    refuse: dict[str, tuple[int, str]] = field(default_factory=dict)
    """A provider call (`register`, `entry`, `cancel`, `link`) → its (HTTP status, error code)."""
    link: str = LINK
    players: list[dict[str, Any]] | None = None
    """The season's players read (#1733); None: an app without it, which answers 404."""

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
            if self.status is not None:
                return httpx.Response(200, json={"season": self.status})
            return httpx.Response(200, json={"season": season and {"id": str(season["id"])}})
        if path.startswith("/api/provider/seasons/") and path.endswith("/players"):
            if self.players is None or season is None or path.split("/")[4] != str(season["id"]):
                return httpx.Response(404, json={"error": "Not found"})
            return httpx.Response(200, json={"players": self.players})
        if path.startswith("/api/provider/"):
            return self.provider(request, path.removeprefix("/api/provider"))
        if path == "/api/seasons":
            return httpx.Response(200, json=[] if season is None else [season])
        if season is not None and path == f"/api/seasons/{season['id']}":
            return httpx.Response(200, json=self.answer)
        return httpx.Response(404, json={"error": "Season not found"})

    def provider(self, request: httpx.Request, path: str) -> httpx.Response:
        del path  # split the raw path: a quoted id keeps its slashes out of the split
        raw = request.url.raw_path.decode().split("?")[0].removeprefix("/api/provider")
        parts = raw.strip("/").split("/")
        call = {
            ("POST", 1): "link",
            ("POST", 3): "register",
            ("GET", 5): "entry",
            ("DELETE", 5): "cancel",
        }[(request.method, len(parts))]
        if call in self.refuse:
            status, code = self.refuse[call]
            return refused(status, code)
        body = json.loads(request.read()) if request.content else {}
        if call == "link":
            expires = "2026-12-29T10:15:00Z"
            return httpx.Response(200, json={"url": self.link, "expires_at": expires})
        season = self.status
        if season is None or parts[1] != season["id"]:
            return refused(404, "no_season")
        uid = parts[4] if len(parts) == 5 else str(body.get("discord_user_id"))
        mine = self.entries.get(uid)
        if call == "entry":
            return httpx.Response(200, json=mine) if mine else refused(404, "not_registered")
        if season["state"] != "register":
            return refused(409, "registration_closed")
        if call == "cancel":
            if mine is None:
                return refused(404, "not_registered")
            del self.entries[uid]
            season["registered"] -= 1
            return httpx.Response(204)
        if mine is not None:
            return httpx.Response(200, json={"id": mine["id"], "created": False})
        name = str(body.get("name") or "")
        if not 1 <= len(name) <= 18:
            return refused(400, "invalid_request")
        if any(e["name"] == name for e in self.entries.values()):
            return refused(409, "name_taken")
        if season["registered"] >= MOST:
            return refused(409, "registration_closed")
        entry = {"id": str(len(self.entries) + 41), "name": name, "team_id": None}
        self.entries[uid] = entry
        season["registered"] += 1
        return httpx.Response(201, json={"id": entry["id"], "created": True})

    def client(self) -> FinalsApp:
        async def resolve(host: str) -> list[str]:
            return self.addresses.get(host, [PUBLIC])

        async def own_host(host: str) -> bool:
            return host.endswith(".example.test")

        http = httpx.AsyncClient(transport=httpx.MockTransport(self.handle))
        return FinalsApp(http, resolve=resolve, own_host=own_host, deadline=0.5)


def refused(status: int, code: str) -> httpx.Response:
    return httpx.Response(status, json={"error": {"code": code, "message": "m"}})


async def drip() -> AsyncIterator[bytes]:
    yield b"["
    await asyncio.sleep(3600)
    yield b"]"


async def huge() -> AsyncIterator[bytes]:
    chunk = b" " * 65536
    for _ in range(MAX_ANSWER // len(chunk) + 1):
        yield chunk
    yield b"[]"
