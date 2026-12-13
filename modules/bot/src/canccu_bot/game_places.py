"""Each top game's last place, for the screens' Top games (#1108; contracts/bot.md, For the
screens): `previous_rank` is the rank a game held before its place last changed, kept until it
changes again. Against an hour ago, as before, the arrows of a 96-hour window were gone again
within the hour, or never came.

Kept in Valkey per event, one field per game in the list (`<rank>:<previous rank or "">`), with
a `*` field that says the list was seen. Every read of the screens (once a minute per event)
writes what changed and renews the key: losing it costs no data, the arrows start over from the
list as it stands, every game in its place. Racing containers write the same fields. A Valkey
outage reads as a lost key, so Top games still answers from Postgres (#1140).
"""

from __future__ import annotations

import logging
from collections.abc import Sequence

from valkey.exceptions import ConnectionError as ValkeyDown
from valkey.exceptions import TimeoutError as ValkeyTimeout

from .lease import KeyStore

log = logging.getLogger(__name__)
# Only an unreachable store: any other error is a bug and should fail the read as it did.
_OUTAGE = (ValkeyDown, ValkeyTimeout)

SEEN = "*"
# Past a week with no screen reading the list, the places start over from the list as it is.
PLACES_TTL_MS = 7 * 24 * 3600_000


def places_key(tenant: str) -> str:
    return f"bot:places:{tenant}"


def _parse(field: str) -> tuple[int, int | None]:
    rank, _, previous = field.partition(":")
    return int(rank), (int(previous) if previous else None)


async def last_places(keys: KeyStore, tenant: str, games: Sequence[str]) -> dict[str, int | None]:
    """The previous rank of each game in `games` (keys, best first): the rank it held before its
    place last changed, its rank when it never changed, None for a game new to the list. The
    first list seen holds every game in its place, as there is nothing to compare it with."""
    key = places_key(tenant)
    try:
        kept = await keys.hash_read(key)
    except _OUTAGE as error:
        log.warning("reading the last places of %s failed: %s", tenant, error)
        # No write either: a store that just failed would likely fail again, and writing the seen
        # field over places it could not read would drop them once it is back.
        return {game: rank for rank, game in enumerate(games, start=1)}
    first = SEEN not in kept
    out: dict[str, int | None] = {}
    put: dict[str, str] = {SEEN: "1"}
    for rank, game in enumerate(games, start=1):
        found = kept.get(game)
        if found is None:
            previous = rank if first else None
        else:
            held, previous = _parse(found)
            if held != rank:
                previous = held
        out[game] = previous
        field = f"{rank}:{'' if previous is None else previous}"
        if found != field:
            put[game] = field
    # A game that left the list is new to it again when it comes back.
    gone = [g for g in kept if g != SEEN and g not in out]
    try:
        await keys.hash_write(key, put, gone, PLACES_TTL_MS)
    except _OUTAGE as error:
        log.warning("writing the last places of %s failed: %s", tenant, error)
    return out
