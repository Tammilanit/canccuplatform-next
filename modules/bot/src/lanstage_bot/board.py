"""The pinned now-and-next board in the guild's `now_and_next` channel (L2 of the step 6 plan;
mockup 10 A; contracts/bot.md, Living messages): the run of show's now and next, as the agenda
answers them for the screens, plus a food line from the orders the bot shows (food.py). The
editor (living.py) posts, pins and edits it.

Now and next come from `GET /internal/agenda/now`, the guest's answer (`public` items only, in
every info-page mode), so Discord, the hub and the screens never disagree (contracts/agenda.md,
Reading); a guild's members are not the event's members."""

from __future__ import annotations

import logging
from datetime import datetime
from typing import Any

import httpx
from lanstage_kit import ServiceIdentity
from lanstage_kit.access import TenantContext
from lanstage_kit.i18n import Words

from .clock import hhmm, zone
from .guard import guarded, strip_foreign_links
from .texts import words

log = logging.getLogger("lanstage_bot.board")

KIND = "board"
KEY = "board"
NOW_AT_MOST, NEXT_AT_MOST = 3, 2
ON_ITS_WAY = ("closed", "placed", "arrived")


class AgendaNow:
    """The agenda's now and next for an event, read as a module with the service identity."""

    def __init__(self, agenda_url: str, identity: ServiceIdentity, http: httpx.AsyncClient) -> None:
        self._url = agenda_url.rstrip("/")
        self._identity = identity
        self._http = http

    async def now(self, tenant: str) -> dict[str, Any] | None:
        """None when the agenda does not answer now: the board then waits for the next try."""
        try:
            response = await self._http.get(
                f"{self._url}/internal/agenda/now",
                params={"tenant_id": tenant},
                headers=self._identity.headers("agenda"),
            )
            body = response.json() if response.status_code == 200 else None
        except httpx.HTTPError, ValueError:
            log.warning("reading now and next of %s failed", tenant, exc_info=True)
            return None
        return body if isinstance(body, dict) else None

    async def items(self, tenant: str) -> list[dict[str, Any]] | None:
        """Every item of the run of show (`GET /internal/agenda/items`), or None when the agenda
        does not answer now."""
        try:
            response = await self._http.get(
                f"{self._url}/internal/agenda/items",
                params={"tenant_id": tenant},
                headers=self._identity.headers("agenda"),
            )
            body = response.json() if response.status_code == 200 else None
        except httpx.HTTPError, ValueError:
            log.warning("reading the run of show of %s failed", tenant, exc_info=True)
            return None
        items = body.get("items") if isinstance(body, dict) else None
        return [i for i in items if isinstance(i, dict)] if isinstance(items, list) else None


def _now_line(item: dict[str, Any], tz: str, say: Words) -> str:
    facts = [str(item.get("title") or "")]
    if item.get("location"):
        facts.append(str(item["location"]))
    line = " · ".join(facts)
    if item.get("kind") == "quiet_hours" and item.get("ends_at"):
        line = say("board.until", line=line, time=hhmm(item["ends_at"], tz, say.lang))
    return say("board.now", line=line)


def _next_line(item: dict[str, Any], tz: str, say: Words) -> str:
    facts = [hhmm(item.get("starts_at"), tz, say.lang), str(item.get("title") or "")]
    if item.get("location"):
        facts.append(str(item["location"]))
    return say("board.next", line=" · ".join(f for f in facts if f))


def _food_line(orders: list[dict[str, Any]], tz: str, say: Words) -> str:
    said = []
    for state in sorted(orders, key=lambda s: -int(s.get("seq") or 0)):
        step, seq = state["state"], state["seq"]
        if step == "open":
            closes = hhmm(state["closes_at"], tz, say.lang)
            said.append(say("board.order_open", seq=seq, time=closes))
        elif step in ON_ITS_WAY:
            said.append(say(f"board.order_{step}", seq=seq))
    return say("board.food", orders=" · ".join(said)) if said else say("board.food_none")


def message(
    ctx: TenantContext,
    agenda: dict[str, Any],
    orders: list[dict[str, Any]] | None,
    name: str | None,
    color: int | None,
    at: datetime,
    lang: str = "en",
) -> dict[str, Any]:
    """The board, in the event's language; `orders` is None when the event has no food (its pizza
    flag is off)."""
    tz, say = ctx["time_zone"], words(lang)
    hosts = [] if ctx["primary_hostname"] is None else [ctx["primary_hostname"]]
    current = list(agenda.get("current") or [])[:NOW_AT_MOST]
    coming = list(agenda.get("next") or [])[:NEXT_AT_MOST]
    lines = [_now_line(i, tz, say) for i in current] or [say("board.nothing_now")]
    lines += [_next_line(i, tz, say) for i in coming] or [say("board.nothing_next")]
    if orders is not None:
        lines.append(_food_line(orders, tz, say))
    day = say(f"board.day.{at.astimezone(zone(tz)).isoweekday()}")
    title = say("board.title", name=name or say("board.run_of_show"), day=day)
    embed: dict[str, Any] = {
        "title": strip_foreign_links(title, hosts)[:256],
        "description": strip_foreign_links("\n".join(lines), hosts),
        "footer": {"text": say("board.footer", time=hhmm(at, tz, lang))},
    }
    if color is not None:
        embed["color"] = color
    return guarded({"content": "", "embeds": [embed]})
