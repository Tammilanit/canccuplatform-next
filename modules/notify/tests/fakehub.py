"""The hub's reads as fakes: what the check-in's done page, the front door, Schedule, Play and Now
read as the person from other modules (hub.HubReader, now_sources.NowReader)."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any


@dataclass
class FakeHub:
    """What the check-in's done page and the front door read as the person: the venue's Wi-Fi,
    what is on now and the live announcements (`GET /api/tenants/current/venue-info`,
    `GET /api/agenda/now`, `GET /api/moments/announcements/live`)."""

    wifi: list[dict[str, Any]] = field(default_factory=list)
    now: dict[str, Any] | None = field(default_factory=lambda: {"current": [], "next": []})
    """None: the agenda did not answer."""
    wifi_for: set[str] | None = None
    """The visitor addresses tenants serves the venue info to (venue_only); None: everyone."""
    asked: list[tuple[str, str | None]] = field(default_factory=list)
    asked_now: list[tuple[str, str | None]] = field(default_factory=list)
    now_ips: list[str | None] = field(default_factory=list)
    """The visitor's address handed to agenda, as it judges the info-page mode by it."""
    now_zones: list[str | None] = field(default_factory=list)
    live: list[dict[str, Any]] | None = field(default_factory=list)
    """Moments' live announcements (`GET /api/moments/announcements/live`); None: no answer."""
    asked_live: list[tuple[str, str | None]] = field(default_factory=list)
    kinds: list[dict[str, Any]] | None = field(
        default_factory=lambda: [{"key": "meal", "name": "Meal"}]
    )
    """The agenda's kinds (`GET /api/agenda/kinds`); None: no answer."""
    asked_kinds: list[tuple[str, str | None]] = field(default_factory=list)
    play: dict[str, Any] = field(default_factory=lambda: {"state": "signed_out"})
    """The tournament's reads for the Play tab (`me/summary`, `me/matches`, `me/sessions`)."""
    asked_play: list[tuple[str, str | None]] = field(default_factory=list)

    schedule: dict[str, Any] = field(
        default_factory=lambda: {"state": "ok", "items": [], "kinds": {}}
    )
    """Schedule's reads (`GET /api/agenda/items`, `GET /api/agenda/kinds`) as hub.py gives them."""
    asked_schedule: list[tuple[str, str | None, str | None]] = field(default_factory=list)

    async def agenda_schedule(
        self, host: str, cookie: str | None, client_ip: str | None = None
    ) -> dict[str, Any]:
        self.asked_schedule.append((host, cookie, client_ip))
        return self.schedule

    async def tournament_play(self, host: str, cookie: str | None) -> dict[str, Any]:
        self.asked_play.append((host, cookie))
        return self.play

    async def venue_wifi(
        self, host: str, cookie: str | None, client_ip: str | None = None
    ) -> list[dict[str, Any]]:
        self.asked.append((host, cookie))
        if self.wifi_for is not None and client_ip not in self.wifi_for:
            return []  # tenants' 403 under venue_only, which HubReader reads as no rows
        return self.wifi

    async def agenda_now(
        self, host: str, cookie: str | None, client_ip: str | None = None, zone: str | None = None
    ) -> dict[str, Any] | None:
        self.asked_now.append((host, cookie))
        self.now_ips.append(client_ip)
        self.now_zones.append(zone)
        if zone is not None and not re.fullmatch(r"[a-z0-9_][a-z0-9_-]{0,31}", zone):
            return None  # the agenda's 400 for a zone key it does not take, read as no answer
        return self.now

    async def announcements(
        self, host: str, cookie: str | None, client_ip: str | None = None
    ) -> list[dict[str, Any]] | None:
        self.asked_live.append((host, cookie))
        return self.live

    async def agenda_kinds(self, host: str, cookie: str | None) -> list[dict[str, Any]] | None:
        self.asked_kinds.append((host, cookie))
        return self.kinds


@dataclass
class FakeNowSources:
    """Now's other reads (now_sources.NowReader): what a zone's screens show, the open pizza
    orders, each module's `me/summary` cards and the hot game. None: the module did not answer."""

    screen: dict[str, Any] | None = None
    asked_screen: list[tuple[str | None, str | None]] = field(default_factory=list)
    """(zone, cookie) of each read of `GET /api/screen/now`."""
    orders: list[dict[str, Any]] | None = field(default_factory=list)
    asked_orders: list[str | None] = field(default_factory=list)
    cards: dict[str, list[dict[str, Any]] | None] = field(default_factory=dict)
    asked_cards: list[tuple[str, str | None]] = field(default_factory=list)
    asked_lang: list[str] = field(default_factory=list)
    surge: dict[str, Any] | None = None
    asked_surge: list[str] = field(default_factory=list)

    async def screen_now(
        self, host: str, cookie: str | None, client_ip: str | None, zone: str | None
    ) -> dict[str, Any] | None:
        self.asked_screen.append((zone, cookie))
        return self.screen

    async def pizza_orders(
        self, host: str, cookie: str | None, client_ip: str | None
    ) -> list[dict[str, Any]] | None:
        self.asked_orders.append(cookie)
        return self.orders

    async def summary(
        self, module: str, host: str, cookie: str, lang: str
    ) -> list[dict[str, Any]] | None:
        self.asked_cards.append((module, cookie))
        self.asked_lang.append(lang)
        return self.cards.get(module, [])

    async def hot_game(self, tenant_id: str) -> dict[str, Any] | None:
        self.asked_surge.append(tenant_id)
        return self.surge
