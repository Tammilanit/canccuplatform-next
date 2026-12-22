"""Where an event's alerts go in Discord, as Alert settings shows it (#1303; plan-alert-settings,
D4 of the step 10 plan): the `alerts` channel and the `alert_role` role are the bot's purposes,
kept by the bot, so admin reads their names from the bot's own `GET /api/bot/guild/purposes` as
the person (their cookie and their address as Caddy forwarded it, on the event's hostname): the
bot checks the right and the event's admin access, whose `restricted` mode reads that address.
Any refusal or failure shows no names, and the page points at the Discord page instead."""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable
from dataclasses import dataclass

import httpx

log = logging.getLogger("lanstage.admin")


@dataclass(frozen=True)
class Targets:
    channel: str | None
    """The `alerts` channel's name in Discord; None while none is bound."""
    role: str | None
    """The `alert_role` role's name; None: Down alerts mention nobody."""


Purposes = Callable[[str, str | None, str | None], Awaitable[Targets | None]]
"""(the event's hostname, the person's cookie, their X-Forwarded-For) -> what the bot says, or
None."""


def bot_purposes(base_url: str, http: httpx.AsyncClient) -> Purposes:
    url = base_url.rstrip("/") + "/api/bot/guild/purposes"

    async def read(host: str, cookie: str | None, forwarded: str | None) -> Targets | None:
        headers = {"host": host} | ({"cookie": cookie} if cookie else {})
        if forwarded:
            headers["x-forwarded-for"] = forwarded
        try:
            response = await http.get(url, headers=headers)
        except httpx.HTTPError as exc:
            log.warning("the bot's purposes did not answer (%s)", type(exc).__name__)
            return None
        if response.status_code != 200:
            return None  # no binding (404), no right, restricted access: the page says where
        bound = {
            p.get("purpose"): p.get("target_name")
            for p in response.json().get("purposes", [])
            if isinstance(p, dict) and p.get("state") == "bound"
        }
        return Targets(bound.get("alerts"), bound.get("alert_role"))

    return read
