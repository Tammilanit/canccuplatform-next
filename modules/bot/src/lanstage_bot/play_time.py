"""Player-hours per game over the event's statistics window (contracts/bot.md, Counts: the
window and the reset; #917, legacy D2 and D16): each player's minutes on a game add up (one plays
1 h, another 2 h: 3 h), over the last `stats_window_hours` hours, and never from before
`stats_since`, the organiser's "Start the statistics from now".

The folded hours (`bot_activity_hour`) carry everything older than the current hour; the minute
rows (`bot_counts_minute`, kept 48 hours) carry the hour not folded yet and the minutes of an hour
the window or the reset cuts through, so the window moves by the minute and the reset holds to the
minute. A cut more than 48 hours back has no minute rows left: there counting starts at the next
whole hour (contracts/bot.md). Nothing is deleted: the reset only moves where counting starts.

Games follow the catalogue (catalogue.py): a listed game by its entry's or Discord's name; an
ignored game's minutes are left out entirely, and kept, so an un-ignore brings them back; an
activity that is no game counts nowhere (contracts/bot.md, Counts). Before the bot holds a copy
of the catalogue, #916's rule: an activity Discord detected (it carries an `application_id`) by
its own name, keyed by that id."""

from __future__ import annotations

import logging
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from lanstage_kit import require_tenant

from .catalogue import HIDDEN, Catalogue
from .counts import HOUR
from .deps import Deps
from .game_places import last_places

log = logging.getLogger(__name__)

DEFAULT_WINDOW_HOURS, MAX_WINDOW_HOURS = 96, 168
"""96: a four-day event (legacy D2); 168: a week, the longest event the setting allows."""
TOP_GAMES = 12
"""As many as the largest box holds; the screen draws the rows that fit (contracts/screen.md)."""

# The folded hours wholly inside [$1, $2) (a fold writes both hour tables at once), plus every
# minute row of [$1, $2) whose hour is not among them: the hour still running, and an hour the
# window's start cuts through.
_PLAYED = """
WITH folded AS (
  SELECT hour FROM bot_counts_hour WHERE hour >= $1 AND hour + interval '1 hour' <= $2
  UNION SELECT hour FROM bot_activity_hour WHERE hour >= $1 AND hour + interval '1 hour' <= $2
)
SELECT name, application_id, sum(minutes)::bigint AS minutes, max(peak) AS peak FROM (
  SELECT name, application_id, player_minutes AS minutes, peak_players AS peak
  FROM bot_activity_hour WHERE hour IN (SELECT hour FROM folded)
  UNION ALL
  SELECT a->>'name', a->>'application_id', (a->>'players')::int, (a->>'players')::int
  FROM bot_counts_minute m, jsonb_array_elements(m.activities) AS a
  WHERE m.minute >= $1 AND m.minute < $2
    AND date_trunc('hour', m.minute) NOT IN (SELECT hour FROM folded)
) played GROUP BY name, application_id
"""


@dataclass(frozen=True)
class Window:
    hours: int
    since: datetime | None
    """The reset (`stats_since`): nothing before it counts. None: never reset."""
    defaulted: bool = False
    """Admin did not answer: the defaults, which know no reset (#932)."""

    def start(self, end: datetime, hours: int | None = None) -> datetime:
        start = end - timedelta(hours=self.hours if hours is None else hours)
        return start if self.since is None or self.since < start else self.since


def parse_since(raw: Any) -> datetime | None:
    """`stats_since` as an aware instant; empty, or anything that is not one, is no reset."""
    if not isinstance(raw, str) or not raw.strip():
        return None
    try:
        moment = datetime.fromisoformat(raw.strip())
    except ValueError:
        log.warning("stats_since %r is not an instant: counting from the start", raw)
        return None
    return moment if moment.tzinfo is not None else moment.replace(tzinfo=UTC)


_DEFAULTED: set[str] = set()
"""Tenants whose window fell back since their settings were last read, so an outage is logged
once per tenant, not on every read (only the log depends on it)."""


async def window(d: Deps) -> Window:
    """The current tenant's window from the bot's settings (admin's `declarations/bot.yaml`).
    While admin does not answer a tenant's first read, the defaults, marked `defaulted` (#932):
    the stats and the screens' top games never fail, nor go empty, because admin was slow; the
    next read asks again, since the kit caches only a read that worked. Each answer then says so
    and leaves out what only the settings can say (#990; stats.py, the Overview)."""
    if d.settings is None:
        return Window(DEFAULT_WINDOW_HOURS, None)
    tenant = require_tenant()
    try:
        await d.settings.ensure()
    except Exception as exc:  # admin down, slow (the kit's 5 s timeout) or answering an error
        if tenant not in _DEFAULTED:
            _DEFAULTED.add(tenant)
            log.warning(
                "bot settings of %s not read (%s): stats use the default %d hours, no reset",
                tenant,
                type(exc).__name__,
                DEFAULT_WINDOW_HOURS,
            )
        return Window(DEFAULT_WINDOW_HOURS, None, defaulted=True)
    _DEFAULTED.discard(tenant)
    hours = d.settings.get("stats_window_hours", DEFAULT_WINDOW_HOURS)
    if isinstance(hours, bool) or not isinstance(hours, int):
        hours = DEFAULT_WINDOW_HOURS
    return Window(min(max(hours, 1), MAX_WINDOW_HOURS), parse_since(d.settings.get("stats_since")))


@dataclass
class Tally:
    games: list[dict[str, Any]] = field(default_factory=list)
    """Most player-minutes first: `key`, `game_id`, `application_id`, `name`, `minutes`, `peak`
    (the most players at once of any one spelling: two spellings played in one minute are two
    activities the bot cannot tell apart from two minutes)."""


def tally(rows: list[Any], cat: Catalogue) -> Tally:
    named: dict[str, dict[str, Any]] = {}
    spelled: dict[str, dict[str, int]] = {}
    out = Tally()
    for row in rows:
        name, app_id, minutes = str(row["name"]), row["application_id"], int(row["minutes"])
        peak = int(row.get("peak") or 0)
        game = cat.place(name, app_id)
        if game == HIDDEN:
            continue
        if isinstance(game, dict):
            key = f"game:{game['id']}"
            entry = named.setdefault(
                key,
                {
                    "key": key,
                    "game_id": game["id"],
                    "application_id": None,
                    "minutes": 0,
                    "peak": 0,
                },
            )
            entry["name"] = str(game["name"])
        elif app_id and cat.interim:
            key = f"app:{app_id}"
            entry = named.setdefault(
                key,
                {"key": key, "game_id": None, "application_id": app_id, "minutes": 0, "peak": 0},
            )
            # A detected game is named as most of its minutes spell it.
            spelling = spelled.setdefault(key, {})
            spelling[name.strip()] = spelling.get(name.strip(), 0) + minutes
        else:
            continue
        entry["minutes"] += minutes
        entry["peak"] = max(entry["peak"], peak)
    for key, spelling in spelled.items():
        # Among equals the first in order, as Playing now (presence_paths.py): one name per game.
        named[key]["name"] = max(sorted(spelling), key=spelling.__getitem__)
    out.games = sorted(named.values(), key=lambda g: (-g["minutes"], g["name"].casefold()))
    return out


async def played(d: Deps, tenant: str, start: datetime, end: datetime) -> Tally:
    """Player-minutes per game in [start, end), named as the module docstring says."""
    if start >= end:
        return Tally()
    async with d.db.tenant(tenant) as conn:
        rows = list(await conn.fetch(_PLAYED, start, end))
    return tally(rows, await d.catalogue(tenant) if rows else Catalogue())


EVER = datetime(1970, 1, 1, tzinfo=UTC)
"""Where counting starts without a reset: before any count."""


async def played_since(d: Deps, tenant: str, w: Window, end: datetime) -> int:
    """Every listed game's player-minutes from the reset on (from the first count without one),
    the window aside: Screen's `hours` milestone, which a window shorter than the event would
    hold back (contracts/bot.md, For the screens; #960)."""
    total = await played(d, tenant, w.since or EVER, end)
    return sum(int(g["minutes"]) for g in total.games)


def hours_of(minutes: int) -> float:
    return round(minutes / 60, 2)


async def top_games(
    d: Deps,
    tenant: str,
    w: Window,
    end: datetime,
    hours: int | None = None,
    *,
    last_place: bool = False,
) -> tuple[list[dict[str, Any]], int]:
    """The top games of the window ending at `end`, each with its rank an hour earlier
    (`previous_rank`, None when it had no minutes then), and the player-minutes of the listed
    games past the top, which a screen shows as "Other games".
    `last_place`: the screens' read, whose `previous_rank` is the rank before the game's last
    change of place instead (game_places.py, #1108). A defaulted window's list is one no screen
    shows (it drops the answer), so it holds every game in its place and leaves the kept places
    alone: saving it would mark moves against places nobody saw."""
    now = await played(d, tenant, w.start(end, hours), end)
    listed = now.games[:TOP_GAMES]
    ranks: Mapping[str, int | None]
    if last_place and w.defaulted:
        ranks = {g["key"]: i for i, g in enumerate(listed, start=1)}
    elif last_place:
        ranks = await last_places(d.keys, tenant, [g["key"] for g in listed])
    else:
        before = await played(d, tenant, w.start(end - HOUR, hours), end - HOUR)
        ranks = {g["key"]: i for i, g in enumerate(before.games, start=1)}
    top = []
    for g in listed:
        entry: dict[str, Any] = {"game_id": g["game_id"], "name": g["name"]}
        if g["game_id"] is None:
            entry["application_id"] = g["application_id"]
        entry["player_hours"] = hours_of(g["minutes"])
        entry["peak_players"] = g["peak"]
        entry["previous_rank"] = ranks.get(g["key"])
        top.append(entry)
    rest = sum(g["minutes"] for g in now.games[TOP_GAMES:])
    return top, rest
