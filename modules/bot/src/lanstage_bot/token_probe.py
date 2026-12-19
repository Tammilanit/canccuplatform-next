"""Whether another bot still holds a gateway session on a token, asked without disturbing it: the
one-token rule (contracts/bot.md, The client pool; ADR 0033), checked when an event brings an own
application, so the platform and an old bot never answer on one token at once.

Discord has no call that lists a token's sessions, and a second session does not close the first.
What it does show is the bot user's presence, folded from all of its sessions as any user's is:
online while one of them is online. So the probe opens its own session as `invisible`, asks for
the bot user's presence in the first server READY names (op 8 with `presences`), and closes
again. Offline then means no other session is live. A bot in no server has no presence to read,
and no server where a second bot on its token could answer anyone, so it passes."""

from __future__ import annotations

import asyncio
from typing import Any

from .gateway import PRESENCES_INTENT, Connector, GatewayClosed

GUILDS_INTENT = 1 << 0
TIMEOUT = 15.0
"""Seconds for the whole probe; well inside the first heartbeat (about 41 s), so none is sent."""


class ProbeFailed(Exception):
    """The check could not be made: Discord's gateway did not answer, or refused the probe."""


class PresenceIntentOff(ProbeFailed):
    """The application lacks the Presence intent, without which no presence can be read."""


def _identify(token: str) -> dict[str, Any]:
    return {
        "op": 2,
        "d": {
            "token": token,
            "intents": GUILDS_INTENT | PRESENCES_INTENT,
            "properties": {"os": "linux", "browser": "lanstage", "device": "lanstage"},
            "presence": {"status": "invisible", "since": None, "activities": [], "afk": False},
        },
    }


async def _until(ws: Any, event: str, guild_id: str | None = None) -> dict[str, Any]:
    while True:
        message = await ws.recv()
        if message.get("op") != 0 or message.get("t") != event:
            continue
        data: dict[str, Any] = message.get("d") or {}
        if guild_id is None or str(data.get("guild_id", data.get("id"))) == guild_id:
            return data


async def _online(ws: Any, token: str) -> bool:
    hello = await ws.recv()
    if hello.get("op") != 10:
        raise ProbeFailed("Discord's gateway did not greet the probe")
    await ws.send(_identify(token))
    ready = await _until(ws, "READY")
    me = str((ready.get("user") or {}).get("id"))
    guilds = ready.get("guilds") or []
    if not guilds:
        return False
    guild_id = str(guilds[0].get("id"))
    await _until(ws, "GUILD_CREATE", guild_id)  # op 8 waits for the guild to be available
    request = {"guild_id": guild_id, "user_ids": [me], "presences": True}
    await ws.send({"op": 8, "d": request})
    chunk = await _until(ws, "GUILD_MEMBERS_CHUNK", guild_id)
    for presence in chunk.get("presences") or []:
        user = presence.get("user") or {}
        if str(user.get("id")) == me and presence.get("status") not in (None, "offline"):
            return True
    return False


async def held_elsewhere(connect: Connector, gateway_url: str, token: str) -> bool:
    """True while another session shows the token's bot user online."""
    ws = None
    try:
        async with asyncio.timeout(TIMEOUT):
            ws = await connect(f"{gateway_url}?v=10&encoding=json")
            return await _online(ws, token)
    except TimeoutError:
        raise ProbeFailed("Discord's gateway did not answer the probe in time") from None
    except GatewayClosed as closed:
        if closed.code == 4014:
            raise PresenceIntentOff("the application has no Presence intent") from None
        raise ProbeFailed(f"the gateway closed the probe ({closed.code})") from None
    except OSError as exc:
        raise ProbeFailed(f"Discord's gateway cannot be reached ({type(exc).__name__})") from None
    finally:
        if ws is not None:
            await ws.close(1000)  # a normal close ends the probe's session: it leaves nothing on
