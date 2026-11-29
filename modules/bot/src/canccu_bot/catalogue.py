"""The event's games catalogue, for the stats' top games (contracts/bot.md, Counts): an activity
name is free text a guild member controls, so only an activity that matches a game of the
catalogue is ever named to people (contracts/bot.md, Who plays what).

Seam: `games_catalogue` answers the empty catalogue until the Games track's module serves it
(`modules/games` has no code yet), so until then the top games list is empty; the activities'
player-minutes are kept meanwhile, and match once the catalogue is read."""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any, Final, Literal

HIDDEN: Final = "hidden"


async def games_catalogue(tenant: str) -> list[dict[str, Any]]:
    """The event's games as `GET /api/games/catalogue/{game_id}` returns each, hidden and merged
    ones included."""
    del tenant
    return []


def _key(name: str) -> str:
    return " ".join(name.split()).casefold()


def match(
    name: str, application_id: str | None, games: Iterable[dict[str, Any]]
) -> dict[str, Any] | None:
    """The games contract's rule (contracts/games.md, The catalogue): the application id first,
    then the name aliases trimmed and without case. A hidden or merged game never matches."""
    active = [g for g in games if g.get("status") == "active"]
    ids = {a: g for g in active for a in (g.get("discord") or {}).get("application_ids") or []}
    if application_id is not None and application_id in ids:
        return ids[application_id]
    for g in active:
        aliases = (g.get("discord") or {}).get("name_aliases") or []
        if _key(name) in {_key(a) for a in aliases}:
            return g
    return None


def _by_id(application_id: str | None, games: list[dict[str, Any]]) -> dict[str, Any] | None:
    if application_id is None:
        return None
    owners = (g for g in games if application_id in _discord(g, "application_ids"))
    return next(owners, None)


def _by_name(name: str, games: list[dict[str, Any]]) -> dict[str, Any] | None:
    owners = (g for g in games if _key(name) in {_key(a) for a in _discord(g, "name_aliases")})
    return next(owners, None)


def _discord(game: dict[str, Any], field: str) -> list[str]:
    return list((game.get("discord") or {}).get(field) or [])


def place(
    name: str, application_id: str | None, games: Iterable[dict[str, Any]]
) -> dict[str, Any] | Literal["hidden"] | None:
    """Where an activity counts: its active game, HIDDEN (left out entirely), or None (no game).
    The application id decides first across active and hidden games, then the names (games.md):
    a hidden game's alias never hides an activity whose id is an active game's. Where an active
    and a hidden game claim the same identifier, hidden wins: a moderator's hide holds."""
    known = [g for g in games if g.get("status") in ("active", HIDDEN)]
    hidden_first = sorted(known, key=lambda g: g.get("status") != HIDDEN)
    for found in (_by_id(application_id, hidden_first), _by_name(name, hidden_first)):
        if found is not None:
            return HIDDEN if found.get("status") == HIDDEN else found
    return None
