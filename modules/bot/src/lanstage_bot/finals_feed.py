"""The demo's fixed Finals feed (O7; events/demo/finals-feed.json): on a dev version with
`LANSTAGE_BOT_FINALS_FEED` set, it answers for `https://finals.demo.test` in place of a mini
tourney, so the demo stack, its screens and its screenshots have a season without the app.

Its stages (sign-up open, drawn, playing, the final, champions) follow the clock, each
`stage_minutes` long, round and round: a stack that runs a while tells each piece of news once,
as a live season would. The key is the feed's own `key`; any other is refused, as the app does."""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from typing import Any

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
        return 404, None
