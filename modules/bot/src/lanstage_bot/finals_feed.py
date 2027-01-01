"""The demo's fixed Finals feed (O7; events/demo/finals-feed.json): on a dev version with
`LANSTAGE_BOT_FINALS_FEED` set, it answers for `https://finals.demo.test` in place of a mini
tourney, so the demo stack, its screens and its screenshots have a season without the app.

Its stages (sign-up open, drawn, playing, the final, champions) follow the clock, each
`stage_minutes` long, round and round: a stack that runs a while tells each piece of news once,
as a live season would. The key is the feed's own `key`; any other is refused, as the app does."""

from __future__ import annotations

import json
import os
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import httpx
from lanstage_kit import TenantResolver, UnknownHost

from .config import Hosts
from .finals_app import FinalsApp

ADDRESS = "https://finals.demo.test"


class Feed:
    def __init__(self, data: dict[str, Any], now: Callable[[], datetime]) -> None:
        self._key = str(data["key"])
        self._minutes = int(data["stage_minutes"])
        self._stages: list[dict[str, Any]] = list(data["stages"])
        self._now = now

    @classmethod
    def load(cls, path: str, now: Callable[[], datetime]) -> Feed:
        return cls(json.loads(Path(path).read_text()), now)

    def serves(self, address: str) -> bool:
        return address == ADDRESS

    def stage(self) -> dict[str, Any]:
        minute = int(self._now().timestamp() // 60)
        return self._stages[(minute // self._minutes) % len(self._stages)]

    def answer(self, key: str, path: str) -> tuple[int, Any]:
        if key != self._key:
            return 401, None
        season: dict[str, Any] = self.stage()["season"]
        s = season["season"]
        if path == "/api/provider/status":
            return 200, {"season": {"id": str(s["id"]), "name": s["name"], "state": s["state"]}}
        if path == "/api/seasons":
            row = {k: s[k] for k in ("id", "name", "state", "format", "created_at", "mode")}
            return 200, [{**row, "team_count": len(season["teams"])}]
        if path == f"/api/seasons/{s['id']}":
            return 200, season
        if path == f"/api/provider/seasons/{s['id']}/players":
            # Made-up players with no Discord account: the demo tells nobody (#1733).
            players = [
                {"discord_user_id": None, "name": p, "team_id": str(t["id"])}
                for t in season["teams"]
                for p in t["players"]
            ]
            return 200, {"players": players}
        return 404, None


def client(
    now: Callable[[], datetime], resolver: TenantResolver, hosts: Hosts, version: str
) -> FinalsApp:
    """The mini tourney's client for the container: its own HTTP client, which never follows a
    redirect nor keeps a connection, the platform's own hostnames refused, and this feed in place
    of an app on a dev version that names one."""

    async def own_host(host: str) -> bool:
        if host in {hosts.signin, hosts.superadmin, urlsplit(hosts.public_url or "").hostname}:
            return True
        try:
            await resolver.resolve(host)
        except UnknownHost:
            return False
        return True

    path = os.environ.get("LANSTAGE_BOT_FINALS_FEED") or None
    feed = Feed.load(path, now) if path and version == "dev" else None
    # No connection kept between reads: the pool keys a connection by the checked address, so a
    # kept one could carry one event's key to an app checked under another event's name.
    http = httpx.AsyncClient(
        follow_redirects=False, limits=httpx.Limits(max_keepalive_connections=0)
    )
    return FinalsApp(http, own_host=own_host, feed=feed)
