"""Notify's `finals` topic, owned by the bot (contracts/notify.md, Topics and sources; U9 A of the
Finals brief): "sign-up is open" and the champions, event-wide, for whoever picks it; off for
everybody until then. Additive (#1733): its personal part, the player's own match message
(finals_calls.py), on by default. The bot tells that news as its own events (finals_news.py), so
Notify turns it into notifications by this registration alone. Sent at every start by every
container (idempotent), until Notify answers."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable
from typing import Any

import httpx
from lanstage_kit import ServiceIdentity

log = logging.getLogger("lanstage_bot.finals_topic")

FIRST_PAUSE_S = 1.0
MAX_PAUSE_S = 60.0
# Refusals that can pass by themselves: Notify not knowing the bot's key yet (401), a Notify older
# than the path (404), a timeout (408), a rate limit (429). Tried again at the longest pause.
PASSING_REFUSALS = frozenset({401, 404, 408, 429})
HALF_A_DAY = 12 * 60
"""A notification held back by quiet hours or the cap is no news after this."""
AN_HOUR = 60
"""The match message: the bot holds it through quiet hours itself and sends it only while the
match is open, so one Notify holds back (the cap) is no news after this."""
NUMBERED = {"field": "data.match.number", "op": "exists"}
A_SERIES = {"field": "data.match.number", "op": "eq", "value": None}
READY_BODY = (
    "You are in {data.team.name}: {data.players}. Against {data.against}."
    " The lobby code: /finals in Discord."
)
READY_BODY_FI = (
    "Olet joukkueessa {data.team.name}: {data.players}. Vastassa {data.against}."
    " Aulan koodi: /finals Discordissa."
)
# Additive (#1731): the team's voice room, when the bot made one; `room` is null otherwise.
A_ROOM = {"field": "data.room", "op": "exists"}
NO_ROOM = {"field": "data.room", "op": "eq", "value": None}
ROOM = " Your voice room: {data.room.name} {data.room.link}"
ROOM_FI = " Puhekanavasi: {data.room.name} {data.room.link}"

# Exactly the contract's JSON block; tests/test_finals_topic.py holds the two together. A change
# here is a contract change (adding is additive, removing is breaking).
FINALS: dict[str, Any] = {
    "key": "finals",
    "owner": "bot",
    "title": "Finals",
    "description": "When a Finals mini tourney opens for sign-up, and its champions",
    "parts": {
        "event": {
            "scope": "event",
            "channels": ["push", "discord_dm"],
            "defaults": {"push": False, "discord_dm": False},
        },
        # Additive (#1733): the player's own match message, on by default (they signed up).
        "personal": {
            "scope": "user",
            "channels": ["push", "discord_dm"],
            "defaults": {"push": True, "discord_dm": False},
        },
    },
    "triggers": [
        {
            "event": "bot.finals.signup_opened",
            "part": "event",
            "audience": {"value": "public"},
            "title": "Finals sign-up is open: {data.season.name}",
            "body": "Sign up with /finals in Discord. No team needed: we draw them.",
            "fi": {
                "title": "Finals-ilmoittautuminen auki: {data.season.name}",
                "body": "Ilmoittaudu Discordissa komennolla /finals. Joukkuetta ei tarvita:"
                " arvomme joukkueet.",
            },
            "expires_after_minutes": HALF_A_DAY,
        },
        {
            "event": "bot.finals.champions",
            "part": "event",
            "audience": {"value": "public"},
            "title": "{data.season.name}: the champions",
            "body": "{data.champions.name} won the Finals mini tourney.",
            "fi": {
                "title": "{data.season.name}: mestarit",
                "body": "{data.champions.name} voitti Finals-miniturnauksen.",
            },
            "expires_after_minutes": HALF_A_DAY,
        },
        *(
            {
                "event": "bot.finals.match_ready",
                "part": "personal",
                "recipients": {"user_field": "data.user_id"},
                "where": [where, room],
                "title": "Your match is ready: {data.round.name}" + match,
                "body": READY_BODY + room_en,
                "fi": {
                    "title": "Ottelusi on valmis: {data.round.name}" + ottelu,
                    "body": READY_BODY_FI + room_fi,
                },
                "expires_after_minutes": AN_HOUR,
            }
            for where, match, ottelu in (
                (NUMBERED, ", match {data.match.number}", ", ottelu {data.match.number}"),
                (A_SERIES, "", ""),
            )
            for room, room_en, room_fi in ((NO_ROOM, "", ""), (A_ROOM, ROOM, ROOM_FI))
        ),
    ],
}


async def register(
    http: httpx.AsyncClient,
    notify_url: str,
    identity: ServiceIdentity,
    *,
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
) -> None:
    """PUT the registration until Notify answers. Notify may start after the bot or be down a
    while; the call is idempotent, so every container of every start sends it."""
    url = f"{notify_url.rstrip('/')}/internal/notify/topic-types/{FINALS['key']}"
    pause = FIRST_PAUSE_S
    while True:
        try:
            response = await http.put(url, json=FINALS, headers=identity.headers("notify"))
        except httpx.HTTPError as exc:
            problem = str(exc) or type(exc).__name__
        except Exception:
            # A bad LANSTAGE_NOTIFY_URL, say: sending again cannot mend it.
            log.exception("registering the finals topic with notify failed")
            return
        else:
            if response.status_code < 400:
                log.info("finals topic registered with notify")
                return
            if response.status_code in PASSING_REFUSALS:
                pause = MAX_PAUSE_S
                problem = f"HTTP {response.status_code}"
            elif response.status_code < 500:
                # Notify's own refusal: the same body would get the same answer. The bot serves
                # on; the error says why phones hear nothing of Finals.
                log.error(
                    "notify refused the finals topic: %s %s",
                    response.status_code,
                    response.text[:500],
                )
                return
            else:
                problem = f"HTTP {response.status_code}"
        log.warning("notify not reached (%s); registering again in %.0f s", problem, pause)
        await sleep(pause)
        pause = min(pause * 2, MAX_PAUSE_S)
