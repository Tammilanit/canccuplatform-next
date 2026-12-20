"""The fake's voice routes (#129): moving a member to another voice channel, as a bot with Move
members does, and deleting a channel, which drops whoever was in it as Discord does. Who is in
voice is the guild's `voice`, set by the fake's `join_voice` (what people do)."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from starlette.responses import JSONResponse, Response

from .model import FakeApplication

if TYPE_CHECKING:
    from .fake import FakeDiscord


def _error(status: int, message: str, code: int) -> JSONResponse:
    return JSONResponse({"message": message, "code": code}, status_code=status)


async def move_member(
    fake: FakeDiscord, app: FakeApplication, p: dict[str, str], body: Any
) -> Response:
    guild = fake.guilds.get(p["guild_id"])
    if guild is None or app.id not in guild.bots:
        return _error(403, "Missing Access", 50001)
    member = guild.members.get(p["user_id"])
    if member is None:
        return _error(404, "Unknown Member", 10007)
    if "channel_id" in (body or {}):
        target = body["channel_id"]
        if p["user_id"] not in guild.voice:
            return _error(400, "Target user is not connected to voice.", 40032)
        if target is None:
            guild.voice.pop(p["user_id"], None)
        elif target not in guild.channels:
            return _error(404, "Unknown Channel", 10003)
        else:
            guild.voice[p["user_id"]] = str(target)
    return JSONResponse(member)


async def delete_channel(
    fake: FakeDiscord, app: FakeApplication, p: dict[str, str], body: Any
) -> Response:
    found = fake.channel(p["channel_id"])
    if found is None:
        return _error(404, "Unknown Channel", 10003)
    guild, channel = found
    if app.id not in guild.bots:
        return _error(403, "Missing Access", 50001)
    del guild.channels[p["channel_id"]]
    guild.voice = {u: c for u, c in guild.voice.items() if c != p["channel_id"]}
    return JSONResponse(channel)


ROUTES = [
    ("PATCH", "/guilds/{guild_id}/members/{user_id}", move_member),
    ("DELETE", "/channels/{channel_id}", delete_channel),
]
