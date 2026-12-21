"""The games catalogue as the bot matches against it (contracts/bot.md, Counts; contracts/games.md,
The catalogue): Discord's list of detectable applications, which the games module keeps, and the
event's entries, which carry its ignore list (`status: hidden`), its merges and its own names.

An activity name is free text a guild member controls, so only an activity that matches a listed
game is ever stored, counted or named (contracts/bot.md, Who plays what). Before the bot holds its
first copy of the list, #916's interim rule stays: an activity Discord detected (it carries an
application id) is named by its own name, and free text is left out. While the games module does
not answer, the last good copy of each part is kept (D10)."""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from typing import Any, Final, Literal

import httpx
from lanstage_kit import ServiceIdentity

log = logging.getLogger(__name__)

HIDDEN: Final = "hidden"
LIST_CHECK_SECONDS = 300.0
"""How often the bot asks whether Discord's list changed: games refreshes it once a day."""
ENTRIES_SECONDS = 30.0
"""How long an event's entries are kept before they are read again: an ignore shows that soon."""


def _key(name: str) -> str:
    return " ".join(name.split()).casefold()


def game_id_of(application_id: str) -> str:
    """A game's id is fixed by its Discord application id (contracts/games.md)."""
    return f"g_{application_id}"


@dataclass(frozen=True)
class ListCopy:
    """Discord's list, as the games module serves it to the bot, by version."""

    version: int
    names: dict[str, str]
    """Application id → Discord's name."""
    keys: dict[str, str]
    """A name or alias, trimmed, spaces folded, without case → application id."""

    @classmethod
    def of(cls, version: int, games: Iterable[dict[str, Any]]) -> ListCopy:
        names: dict[str, str] = {}
        keys: dict[str, str] = {}
        for g in games:
            app, name = str(g.get("id") or ""), str(g.get("name") or "")
            if not app or not name:
                continue
            names[app] = name
            for n in [name, *(g.get("aliases") or [])]:
                keys.setdefault(_key(str(n)), app)
        return cls(version, names, keys)


def _discord(game: dict[str, Any], field_name: str) -> list[str]:
    return list((game.get("discord") or {}).get(field_name) or [])


@dataclass(frozen=True)
class Catalogue:
    entries: list[dict[str, Any]] = field(default_factory=list)
    """The event's games as `GET /api/games/catalogue/{game_id}` returns each, every status."""
    listed: ListCopy | None = None

    @property
    def interim(self) -> bool:
        """No copy of the list and no entries yet: #916's rule names detected games."""
        return self.listed is None and not self.entries

    def place(
        self, name: str, application_id: str | None
    ) -> dict[str, Any] | Literal["hidden"] | None:
        """Where an activity counts: its game (`id`, `name`), HIDDEN (left out of every read), or
        None (not a game). The event's entries decide first, the application id before the names
        (a hidden game's alias never hides an activity whose id is an active game's, and where an
        active and a hidden game claim one identifier, hidden wins); then Discord's list."""
        known = [g for g in self.entries if g.get("status") in ("active", HIDDEN)]
        hidden_first = sorted(known, key=lambda g: g.get("status") != HIDDEN)
        owners = (g for g in hidden_first if application_id in _discord(g, "application_ids"))
        by_id = next(owners, None) if application_id is not None else None
        if by_id is not None:
            return self._shown(by_id)
        if self.listed is not None and application_id in self.listed.names:
            return self._listed(application_id)
        key = _key(name)
        by_name = next(
            (g for g in hidden_first if key in {_key(a) for a in _discord(g, "name_aliases")}),
            None,
        )
        if by_name is not None:
            return self._shown(by_name)
        if self.listed is not None and key in self.listed.keys:
            return self._listed(self.listed.keys[key])
        return None

    @staticmethod
    def _shown(game: dict[str, Any]) -> dict[str, Any] | Literal["hidden"]:
        return HIDDEN if game.get("status") == HIDDEN else game

    def _listed(self, application_id: str) -> dict[str, Any] | Literal["hidden"] | None:
        """A listed game by its id: its entry when the event has one (a merged one counts where it
        was merged), else the list's own game, before games has made it an entry."""
        assert self.listed is not None
        gid = game_id_of(application_id)
        for _ in range(4):  # a merge points at an active game; a short chain at most
            entry = next((g for g in self.entries if g.get("id") == gid), None)
            if entry is None:
                break
            if entry.get("status") == "merged" and entry.get("merged_into"):
                gid = str(entry["merged_into"])
                continue
            return self._shown(entry) if entry.get("status") in ("active", HIDDEN) else None
        if gid != game_id_of(application_id):
            return None
        return {"id": gid, "name": self.listed.names[application_id]}


async def no_games(tenant: str) -> Catalogue:
    """No games module to ask (a test, a stack without it): #916's rule throughout."""
    del tenant
    return Catalogue()


class GamesReader:
    """The bot's copy of the catalogue, read from the games module as a module: Discord's list by
    version and each event's entries for a short while; the last good copy of each is kept while
    games does not answer."""

    def __init__(
        self,
        games_url: str,
        identity: ServiceIdentity,
        http: httpx.AsyncClient,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._url = games_url.rstrip("/")
        self._identity = identity
        self._http = http
        self._clock = clock
        self._list: ListCopy | None = None
        self._list_at = float("-inf")
        self._entries: dict[str, tuple[float, list[dict[str, Any]]]] = {}
        # A lock for the list and one per event, never one across every event's HTTP calls:
        # a games module that hangs (8 s per call) would queue every event's minute and reads.
        self._list_lock = asyncio.Lock()
        self._locks: dict[str, asyncio.Lock] = {}

    async def _get(self, path: str, params: dict[str, Any]) -> Any:
        try:
            response = await self._http.get(
                f"{self._url}{path}", params=params, headers=self._identity.headers("games")
            )
            return response.json() if response.status_code == 200 else None
        except (httpx.HTTPError, ValueError):
            log.warning("reading %s from games failed: the last copy stays", path, exc_info=True)
            return None

    async def _refresh_list(self) -> None:
        if self._clock() - self._list_at < LIST_CHECK_SECONDS:
            return
        since = -1 if self._list is None else self._list.version
        body = await self._get("/internal/games/list", {"since_version": since})
        self._list_at = self._clock()
        if not isinstance(body, dict) or body.get("unchanged") is True:
            return
        version, games = body.get("version"), body.get("games")
        # Version 0 is a games module that has not read Discord's list yet: nothing to keep.
        if isinstance(version, int) and version > 0 and isinstance(games, list):
            self._list = ListCopy.of(version, games)

    async def _entries_of(self, tenant: str) -> list[dict[str, Any]]:
        held = self._entries.get(tenant)
        if held is not None and self._clock() - held[0] < ENTRIES_SECONDS:
            return held[1]
        body = await self._get("/internal/games/catalogue", {"tenant_id": tenant})
        games = body.get("games") if isinstance(body, dict) else None
        if not isinstance(games, list):
            # The last copy kept, and asked again only after ENTRIES_SECONDS, as a good read is.
            games = [] if held is None else held[1]
        self._entries[tenant] = (self._clock(), games)
        return games

    async def __call__(self, tenant: str) -> Catalogue:
        # While another call reads the list, the last copy serves; only before the first one
        # is it worth waiting for.
        if self._list is None or not self._list_lock.locked():
            async with self._list_lock:
                await self._refresh_list()
        async with self._locks.setdefault(tenant, asyncio.Lock()):
            entries = await self._entries_of(tenant)
        return Catalogue(entries, self._list)
