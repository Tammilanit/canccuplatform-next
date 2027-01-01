"""The Finals teams' voice rooms as data (#1731; contracts/bot.md, Finals voice): which teams
still play, what their rooms are called, and which open matches are live by the people in them.
The rooms themselves are made and removed by finals_voice.py on match_rooms' machinery; the live
read is the internal read's (finals_internal.py), from counts only: who is in a room never
leaves the bot."""

from __future__ import annotations

from collections import Counter
from typing import Any

from . import finals_formats as formats
from .deps import Deps
from .guard import strip_foreign_links
from .live import MATCH_VOICE, live_key
from .match_rooms import FINALS_RUN
from .texts import text

PURPOSE = "finals_voice"
LIVE_PEOPLE = 2
"""A team is in its room with at least this many people; a match is live with two such teams."""


def run_of(season_id: str) -> str:
    return f"{FINALS_RUN}{season_id}"


def key_of(team_id: str) -> str:
    return f"team:{team_id}"


def team_label(team: dict[str, Any], lang: str) -> str:
    """The team as people read it: its name, or "Team 3" when the app gave only a number or
    nothing (the screens' rule), never a link someone typed."""
    name = " ".join(strip_foreign_links(str(team.get("name") or ""), []).split())
    if not name or name.isdigit():
        return text("finals.team_n", lang, n=name or team["id"])
    return name


def room_name(team: dict[str, Any], lang: str) -> str:
    return text("finals.room", lang, team=team_label(team, lang))


def playing(v: dict[str, Any] | None) -> list[dict[str, Any]]:
    """The teams of an active season that can still play, in the app's order: a team in an open
    match, one whose last decided match sends its place on (by the targets), or one still in a
    series that is not decided. An unknown format has no targets: its teams play on until the
    season ends."""
    if v is None or v["season"]["state"] != "active" or not v["rounds"]:
        return []
    fmt = v["season"]["format"]
    series = formats.SERIES.get(fmt, set()) | {v["rounds"][-1]["round"]}
    last: dict[str, tuple[int, dict[str, Any]]] = {}
    for r in v["rounds"]:
        for m in sorted(r["matches"], key=lambda m: m["game"]):
            for t in m["teams"]:
                last[t] = (r["round"], m)
    live_round = v["live_round"]

    def plays(team_id: str) -> bool:
        if team_id not in last:
            return True  # drawn, not yet in a match
        round_, m = last[team_id]
        if m["status"] == "open":
            return True
        if round_ in series:
            # Decided once the app made a later round (or the season ended), as on the screens:
            # no open match at all is a series waiting for its next game.
            return live_round is None or live_round <= round_
        if not v["season"]["known_format"]:
            return True
        result = m["result"] or []
        place = result.index(team_id) + 1 if team_id in result else None
        exact = [t for t in m["targets"] if t["place"] == place]
        return bool(exact or [t for t in m["targets"] if t["place"] == "rest"])

    return [t for t in v["teams"] if plays(t["id"])]


def live(v: dict[str, Any], people: dict[str, int]) -> dict[str, bool]:
    """Per open match id, whether at least two of its teams have at least two people each in
    their rooms (`people`: per team id, how many are in its room)."""
    out: dict[str, bool] = {}
    for r in v["rounds"]:
        for m in r["matches"]:
            if m["status"] == "open":
                there = sum(1 for t in m["teams"] if people.get(t, 0) >= LIVE_PEOPLE)
                out[m["id"]] = there >= 2
    return out


async def rooms(d: Deps, tenant: str, season_id: str) -> dict[str, str]:
    """The season's stored rooms: team id → channel id."""
    async with d.db.tenant(tenant) as conn:
        rows = await conn.fetch(
            "SELECT team_id, channel_id FROM bot_match_rooms"
            " WHERE run_id = $1 AND channel_id IS NOT NULL AND team_id IS NOT NULL",
            run_of(season_id),
        )
    return {r["team_id"]: r["channel_id"] for r in rows}


async def bound(d: Deps, tenant: str) -> bool:
    """Whether a `finals_voice` category is picked: rooms are made then."""
    async with d.db.tenant(tenant) as conn:
        found = await conn.fetchval("SELECT 1 FROM bot_purposes WHERE purpose = $1", PURPOSE)
    return found is not None


async def room_of(d: Deps, tenant: str, season_id: str, team_id: str) -> dict[str, str] | None:
    """The team's room as the match message names it: its name and a link to it."""
    async with d.db.tenant(tenant) as conn:
        row = await conn.fetchrow(
            "SELECT r.name, r.channel_id, b.guild_id FROM bot_match_rooms r"
            " JOIN bot_bindings b ON true"
            " WHERE r.run_id = $1 AND r.room_key = $2 AND r.channel_id IS NOT NULL",
            run_of(season_id),
            key_of(team_id),
        )
    if row is None:
        return None
    link = f"https://discord.com/channels/{row['guild_id']}/{row['channel_id']}"
    return {"name": row["name"], "link": link}


async def people(d: Deps, tenant: str, season_id: str) -> dict[str, int]:
    """Per team, how many people are in its room now: the holder's voice state in Valkey
    (room_watch.py), counted, so any container answers the same."""
    by_room = await rooms(d, tenant, season_id)
    if not by_room:
        return {}
    kept = await d.keys.hash_read(live_key(tenant, MATCH_VOICE))
    per_channel = Counter(value.partition(" ")[0] for value in kept.values())
    return {team: per_channel[channel] for team, channel in by_room.items()}
