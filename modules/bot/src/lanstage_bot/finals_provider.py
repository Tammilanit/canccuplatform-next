"""The mini tourney's provider API for `/finals` (contracts/finals.md, The provider API): the one
place that knows its paths, port of the legacy bot's `services/finals_provider.py` and
`utils/tourney_guard.py` at 12f2b03. Every call goes through the connection's address guard
(finals_app.py) with the event's key; the app's error code is `Refused`, anything else (no
answer, a server error, an answer without a code) `Unreachable`, which `/finals` says as one
"try again later".

What the app answers is other people's words: a season's or a team's name may hold a mention or a
link. The framework's guard pings nobody; the text keeps only links on the connection's public
address, and the page link becomes a button only when it is on that address."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

from .deps import Deps
from .finals_app import FinalsApp, FinalsError
from .finals_settings import command
from .framework import Refused, Unreachable

BASE = "/api/provider"
NICK_MAX = 18
"""The app's longest player name."""
_NICK_DISALLOWED = re.compile(r"[^\w .\-]", re.UNICODE)
_URL = re.compile(r"(?i)\b(?:https?|discord)://[^\s<>()\[\]]+|\bwww\.[^\s<>()\[\]]+")


def sanitize_nick(raw: str) -> str:
    """A server nickname as a player name: odd characters dropped, spaces collapsed, cut to 18."""
    text = re.sub(r"\s", " ", unicodedata.normalize("NFKC", raw or ""))
    text = "".join(ch for ch in text if unicodedata.category(ch)[0] != "C")
    text = _NICK_DISALLOWED.sub("", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:NICK_MAX].strip()


def is_public_url(url: str, public: str) -> bool:
    """On the public address: a prefix that ends at a URL boundary."""
    base = (public or "").rstrip("/")
    if not url or not base or not url.startswith(base):
        return False
    rest = url[len(base) :]
    return rest == "" or rest[0] in "/?#"


def public_url_or_empty(url: str, public: str) -> str:
    return url if is_public_url(url, public) else ""


def strip_foreign_urls(text: str, public: str) -> str:
    """`text` without any link that is not on the public address."""
    return _URL.sub(lambda m: m.group(0) if is_public_url(m.group(0), public) else "", text)


def _segment(value: str) -> str:
    return quote(str(value), safe="")


@dataclass
class FinalsProvider:
    app: FinalsApp
    address: str
    key: str
    public: str
    """Where people open the app: the connection's public address, else its address."""

    async def _call(self, method: str, path: str, payload: Any = None) -> Any:
        try:
            status, body = await self.app.send(method, self.address, self.key, path, payload)
        except FinalsError as exc:
            raise Unreachable() from exc
        if status >= 400:
            error = body.get("error") if isinstance(body, dict) else None
            code = error.get("code") if isinstance(error, dict) else None
            if isinstance(code, str) and code:
                raise Refused(code)
            raise Unreachable()
        if status != 204 and not isinstance(body, dict):
            raise Unreachable()
        return body

    def _entry(self, season_id: str, user_id: str) -> str:
        return f"{BASE}/seasons/{_segment(season_id)}/entries/by-discord/{_segment(user_id)}"

    async def status(self) -> dict[str, Any] | None:
        """The current season, or None."""
        season = (await self._call("GET", f"{BASE}/status")).get("season")
        return season if isinstance(season, dict) else None

    async def register(self, season_id: str, user_id: str, name: str) -> dict[str, Any]:
        """`{"id", "created"}`: created is False when the person had an entry already."""
        path = f"{BASE}/seasons/{_segment(season_id)}/entries"
        answer: dict[str, Any] = await self._call(
            "POST", path, {"discord_user_id": user_id, "name": name}
        )
        return answer

    async def entry(self, season_id: str, user_id: str) -> dict[str, Any]:
        answer: dict[str, Any] = await self._call("GET", self._entry(season_id, user_id))
        return answer

    async def cancel(self, season_id: str, user_id: str) -> None:
        await self._call("DELETE", self._entry(season_id, user_id))

    async def link(self, user_id: str, name: str, role_ids: tuple[str, ...]) -> dict[str, Any]:
        """`{"url", "expires_at"}`: the person's page link, admin when a role is on the app's
        list."""
        body = {"discord_user_id": user_id, "discord_username": name, "role_ids": list(role_ids)}
        answer: dict[str, Any] = await self._call("POST", f"{BASE}/links", body)
        return answer

    async def season(self, season_id: str) -> dict[str, Any]:
        """The season read (its teams with their players), read at the moment: teams can be
        swapped."""
        answer: dict[str, Any] = await self._call("GET", f"/api/seasons/{_segment(season_id)}")
        return answer


async def of(d: Deps, tenant: str) -> FinalsProvider | None:
    """The event's provider while `/finals`' switch is on there (the setting `finals_command`),
    else None: a server that still lists `/finals` after it went off gets no answer from here."""
    from .providers import FINALS, opened  # providers → guild → commands → /finals: a cycle

    if d.finals is None or await command(d, tenant) is not True:
        return None
    async with d.db.tenant(tenant) as conn:
        row = await conn.fetchrow(
            "SELECT c.address, c.public_address, s.secret FROM bot_finals_connections c"
            " JOIN bot_provider_secrets s ON s.provider = $1",
            FINALS,
        )
    key = None if row is None else opened(d, tenant, FINALS, row["secret"])
    if row is None or key is None:
        return None
    return FinalsProvider(d.finals, row["address"], key, row["public_address"] or row["address"])
