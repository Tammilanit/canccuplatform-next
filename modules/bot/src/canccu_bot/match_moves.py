"""The moves, urgent messages and roster snapshots the matches module's buttons ask for (#129;
contracts/bot.md, Match voice). Nothing here decides who goes where: each request lists its
people and rooms, and the bot only does it and says how it went (the step 7 plan: matches and
the tournament decide, the bot only does).

A move needs the person in voice: Discord refuses anyone else (40032), and those are the ones an
urgent request messages with their team and room (U22 C). The messages go through the same
per-event DM queue and guard as Notify's (D11): they ping nobody and carry no link at all, only
the room to join as a channel mention."""

from __future__ import annotations

import logging
import re
from typing import Any

from .dms import Dms
from .guard import guarded, strip_foreign_links
from .match_rooms import Job
from .rest import RestError
from .room_watch import RoomWatch

log = logging.getLogger("canccu_bot.match_moves")

NOT_IN_VOICE = 40032
SNOWFLAKE = re.compile(r"^[0-9]{17,20}$")
UNNAMED = "Discord member"


def person(value: Any) -> dict[str, Any]:
    """A Person (contracts/events.md, People in events) as the request named them."""
    p = value if isinstance(value, dict) else {}
    user, discord = p.get("user_id"), p.get("discord_user_id")
    return {
        "user_id": user if isinstance(user, str) else None,
        "discord_user_id": discord if isinstance(discord, str) else None,
        "name": str(p.get("name") or ""),
    }


async def discord_id(job: Job, p: dict[str, Any]) -> str | None:
    """Their Discord id: as the request says, else from their platform user's Discord link."""
    found = p["discord_user_id"]
    if found is None and p["user_id"] is not None:
        try:
            found = await job.d.users.discord_id(p["user_id"])
        except Exception:
            log.warning("the Discord id of a player of %s was not read", job.tenant, exc_info=True)
    return found if isinstance(found, str) and SNOWFLAKE.match(found) else None


def urgent_body(job: Job, team: Any, room: dict[str, Any]) -> dict[str, Any]:
    """The urgent message: the team and the room to join. Team and room names are the crew's
    words, so they keep no link."""
    hosts = [h for h in [job.ctx["primary_hostname"]] if h]
    lines = []
    if isinstance(team, str) and team:
        lines.append(f"Your team: **{strip_foreign_links(team, hosts)}**")
    name = strip_foreign_links(str(room["name"]), hosts)
    lines.append(f"Join **{name}** in voice now: <#{room['channel_id']}>")
    embed = {"title": "Your match is on", "description": "\n".join(lines)}
    return guarded({"content": "", "embeds": [embed]})


class Mover:
    def __init__(self, dms: Dms, watch: RoomWatch) -> None:
        self._dms = dms
        self._watch = watch

    def _message(
        self, job: Job, app_id: str, uid: str | None, team: Any, room: dict[str, Any] | None
    ) -> None:
        if uid is not None and room is not None:
            self._dms.enqueue(job.tenant, app_id, uid, urgent_body(job, team, room))

    async def moves(self, job: Job, app_id: str, rooms: dict[str, Any]) -> dict[str, Any]:
        """Each person to their room; with `urgent`, the ones not moved get their message."""
        urgent = job.data.get("urgent") is True
        moved: list[dict[str, Any]] = []
        not_in_voice: list[dict[str, Any]] = []
        not_moved: list[dict[str, Any]] = []
        for move in job.data.get("moves") or []:
            if not isinstance(move, dict):
                continue
            p = person(move.get("person"))
            room = rooms.get(str((move.get("to") or {}).get("room_key")))
            uid = await discord_id(job, p)
            if uid is None:
                not_in_voice.append(p)
                continue
            if room is None:
                not_moved.append(p)  # no room of this run under that key
                continue
            path = f"/guilds/{job.guild_id}/members/{uid}"
            try:
                body = {"channel_id": room["channel_id"]}
                await job.rest.request("PATCH", path, tenant=job.tenant, json=body)
            except RestError as exc:
                (not_in_voice if exc.discord_code == NOT_IN_VOICE else not_moved).append(p)
                if urgent:
                    self._message(job, app_id, uid, move.get("team"), room)
                continue
            moved.append(p)
        return {"moved": moved, "not_in_voice": not_in_voice, "not_moved": not_moved}

    async def messages(self, job: Job, app_id: str, rooms: dict[str, Any]) -> None:
        """The "people" knob: these urgent messages once more."""
        for m in job.data.get("messages") or []:
            if not isinstance(m, dict):
                continue
            uid = await discord_id(job, person(m.get("person")))
            room = rooms.get(str((m.get("to") or {}).get("room_key")))
            self._message(job, app_id, uid, m.get("team"), room)

    async def _name(self, job: Job, uid: str) -> str | None:
        """The member's name in the guild; None for a bot, which is nobody on a roster."""
        try:
            path = f"/guilds/{job.guild_id}/members/{uid}"
            member = await job.rest.request("GET", path, tenant=job.tenant)
        except RestError:
            return UNNAMED
        user = member.get("user") or {}
        if user.get("bot") is True:
            return None
        return str(member.get("nick") or user.get("global_name") or user.get("username") or UNNAMED)

    async def roster(self, job: Job, rooms: dict[str, Any]) -> dict[str, Any]:
        """Who is in each room asked for, with how long they have been in it."""
        by_channel = {r["channel_id"]: r for r in rooms.values()}
        channels = []
        for ch in job.data.get("channels") or []:
            if not isinstance(ch, dict):
                continue
            room = rooms.get(str(ch.get("room_key"))) or by_channel.get(ch.get("channel_id"))
            if room is None:
                continue  # never a room the bot did not make
            members = []
            for uid, dwell in await self._watch.members(job.tenant, room["channel_id"]):
                name = await self._name(job, uid)
                if name is not None:
                    seen = {"user_id": None, "discord_user_id": uid, "name": name}
                    members.append({**seen, "dwell_seconds": dwell})
            team = ch.get("team_id", room["team_id"])
            channels.append({"channel_id": room["channel_id"], "team_id": team, "members": members})
        return {"captured_at": job.d.now().isoformat(), "channels": channels}
