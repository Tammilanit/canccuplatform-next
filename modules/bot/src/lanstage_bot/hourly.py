"""The screens' hourly series (contracts/bot.md, For the screens; #987): each hour of the last
week, from the statistics' reset on, with its highest online and in-voice counts, its chat, its
player-hours and its most played game, for Screen's activity graphs over the whole event, by the
hour and by day, and each bar in the colour of the hour's top game. Its player-hours are the
listed games' only: an ignored game and an activity that is no game are in no hour.

The highest counts, not the averages: Screen's 24-hour bars are each hour's highest (#918), so a
graph over the whole event agrees with them. Folded hours carry everything older than the current
hour; the minute rows carry the hour still going on, so its bar grows as the live one does. A
game is named as the top games name it (play_time.py), so a bar's colour and the top-games card
agree."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta
from typing import Any

from .catalogue import Catalogue
from .counts import iso
from .deps import Deps
from .play_time import MAX_WINDOW_HOURS, Window, tally

_COUNTS = """
SELECT hour, online_max AS online, in_voice_max AS in_voice, messages FROM bot_counts_hour
WHERE hour >= $1 AND hour < $2
UNION ALL
SELECT date_trunc('hour', minute), max(online), max(in_voice), sum(messages)::int
FROM bot_counts_minute m
WHERE minute >= $1 AND minute < $2
  AND NOT EXISTS (SELECT 1 FROM bot_counts_hour h WHERE h.hour = date_trunc('hour', m.minute))
GROUP BY 1
"""

# As play_time's _PLAYED, per hour: a fold writes both hour tables at once, so an hour in either
# is folded and its kept minutes count no more.
_PLAYED = """
SELECT hour, name, application_id, player_minutes AS minutes FROM bot_activity_hour
WHERE hour >= $1 AND hour < $2
UNION ALL
SELECT date_trunc('hour', m.minute), a->>'name', a->>'application_id',
  sum((a->>'players')::int)
FROM bot_counts_minute m, jsonb_array_elements(m.activities) AS a
WHERE m.minute >= $1 AND m.minute < $2
  AND NOT EXISTS (SELECT 1 FROM bot_counts_hour h WHERE h.hour = date_trunc('hour', m.minute))
  AND NOT EXISTS (SELECT 1 FROM bot_activity_hour h WHERE h.hour = date_trunc('hour', m.minute))
GROUP BY 1, 2, 3
"""


def _first_hour(w: Window, end: datetime) -> datetime:
    """The week's first whole hour, the hour going on its last; an hour the reset cuts through is
    left out, as the public series leaves it."""
    start = end.replace(minute=0, second=0, microsecond=0) - timedelta(hours=MAX_WINDOW_HOURS - 1)
    if w.since is None or w.since <= start:
        return start
    whole = w.since.replace(minute=0, second=0, microsecond=0)
    return whole if whole == w.since else whole + timedelta(hours=1)


async def hourly(d: Deps, tenant: str, w: Window, end: datetime) -> list[dict[str, Any]]:
    """Oldest first; an hour with neither counts nor play is left out: no data is not zero."""
    start = _first_hour(w, end)
    async with d.db.tenant(tenant) as conn:
        counts = list(await conn.fetch(_COUNTS, start, end))
        played = list(await conn.fetch(_PLAYED, start, end))
    by_hour: dict[datetime, list[Any]] = defaultdict(list)
    for row in played:
        by_hour[row["hour"]].append(row)
    catalogue = await d.catalogue(tenant) if played else Catalogue()
    rows = {c["hour"]: c for c in counts}
    out = []
    for at in sorted(set(rows) | set(by_hour)):
        games = tally(by_hour.get(at, []), catalogue)
        minutes = sum(int(g["minutes"]) for g in games.games)
        c = rows.get(at)
        out.append(
            {
                "hour": iso(at),
                "online": None if c is None else c["online"],
                "in_voice": None if c is None else c["in_voice"],
                "messages": None if c is None else c["messages"],
                "player_hours": round(minutes / 60, 2),
                "top_game": games.games[0]["name"] if games.games else None,
            }
        )
    return out
