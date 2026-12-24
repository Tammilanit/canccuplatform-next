"""What the check-in's done page shows beside the confirmation (docs/design/mockups.html, sheet 7;
#441): the venue's Wi-Fi and what is on now, read from the tenants and agenda APIs as the person
reads them, and the front door's live announcements from Moments (#780), so a member sees the
attendee network and its password and a guest only the public ones (contracts/tenants.md, Venue
profile; contracts/agenda.md, Reading).

The request names the event by its hostname and carries the person's cookie, as the browser's own
read would. These rows are extras: a module that does not answer leaves its row out, never the page.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any
from urllib.parse import quote

import httpx

log = logging.getLogger("lanstage.notify")


class HubReader:
    def __init__(
        self,
        tenants_url: str,
        agenda_url: str,
        http: httpx.AsyncClient,
        moments_url: str = "http://moments:8080",
        tournament_url: str = "http://tournament:8080",
    ) -> None:
        self.tenants = tenants_url.rstrip("/")
        self.agenda = agenda_url.rstrip("/")
        self.moments = moments_url.rstrip("/")
        self.tournament = tournament_url.rstrip("/")
        self.http = http

    async def _get(
        self, url: str, host: str, cookie: str | None, client_ip: str | None = None
    ) -> Any:
        headers = {"host": host} | ({"cookie": cookie} if cookie else {})
        # Agenda judges the info-page mode by the caller's address; without this it would judge
        # notify's own, never the visitor's (agenda trusts the forwarded address from the proxies).
        if client_ip:
            headers["x-forwarded-for"] = client_ip
        try:
            response = await self.http.get(url, headers=headers)
            response.raise_for_status()
            return response.json()
        except (httpx.HTTPError, ValueError) as exc:
            log.info("check-in row left out: %s: %s", url, exc)
            return None

    async def venue_wifi(
        self, host: str, cookie: str | None, client_ip: str | None = None
    ) -> list[dict[str, Any]]:
        # The venue info follows the info-page mode (contracts/tenants.md), judged by the
        # visitor's address as the agenda's reads are.
        url = f"{self.tenants}/api/tenants/current/venue-info"
        body = await self._get(url, host, cookie, client_ip)
        wifi = body.get("wifi") if isinstance(body, dict) else None
        return [w for w in wifi if isinstance(w, dict)] if isinstance(wifi, list) else []

    async def agenda_now(
        self, host: str, cookie: str | None, client_ip: str | None = None, zone: str | None = None
    ) -> dict[str, Any] | None:
        """Now and next; with `zone`, that zone's items and those of no zone (Now's place)."""
        url = f"{self.agenda}/api/agenda/now" + (f"?zone={quote(zone)}" if zone else "")
        body = await self._get(url, host, cookie, client_ip)
        return body if isinstance(body, dict) else None

    async def announcements(
        self, host: str, cookie: str | None, client_ip: str | None = None
    ) -> list[dict[str, Any]] | None:
        """The live announcements on the screens (contracts/moments.md, Sending), newest first.
        None: Moments did not answer, or the info-page mode keeps this visitor out."""
        url = f"{self.moments}/api/moments/announcements/live"
        body = await self._get(url, host, cookie, client_ip)
        items = body.get("announcements") if isinstance(body, dict) else None
        return [a for a in items if isinstance(a, dict)] if isinstance(items, list) else None

    async def agenda_kinds(self, host: str, cookie: str | None) -> list[dict[str, Any]] | None:
        """The event's item kinds as the person reads them (contracts/agenda.md, Kinds), for the
        custom editor's value list; None when the agenda does not answer."""
        body = await self._get(f"{self.agenda}/api/agenda/kinds", host, cookie)
        kinds = body.get("kinds") if isinstance(body, dict) else None
        if not isinstance(kinds, list):
            return None
        return [k for k in kinds if isinstance(k, dict) and isinstance(k.get("key"), str)]

    async def agenda_schedule(
        self, host: str, cookie: str | None, client_ip: str | None = None
    ) -> dict[str, Any]:
        """Schedule's reads as the person (contracts/agenda.md, Reading; Kinds): every item they
        may see, cancelled ones too, and the kinds' names. `state`: `ok`, `closed` (the info-page
        mode keeps this visitor out) or `down`."""
        headers = {"host": host} | ({"cookie": cookie} if cookie else {})
        if client_ip:
            headers["x-forwarded-for"] = client_ip  # as _get says: the visitor's address counts
        try:
            items, kinds = await asyncio.gather(
                self.http.get(f"{self.agenda}/api/agenda/items", headers=headers),
                self.http.get(f"{self.agenda}/api/agenda/kinds", headers=headers),
            )
            if items.status_code == 403:
                return {"state": "closed"}
            body = items.raise_for_status().json()
            named = kinds.json().get("kinds") if kinds.is_success else None
        except (httpx.HTTPError, ValueError, AttributeError) as exc:
            log.info("schedule left without the agenda: %s", exc)
            return {"state": "down"}
        listed = body.get("items") if isinstance(body, dict) else None
        if not isinstance(listed, list):
            return {"state": "down"}
        names = {
            k["key"]: k.get("name") or k["key"]
            for k in (named if isinstance(named, list) else [])
            if isinstance(k, dict) and isinstance(k.get("key"), str)
        }
        return {"state": "ok", "items": [i for i in listed if isinstance(i, dict)], "kinds": names}

    async def tournament_play(self, host: str, cookie: str | None) -> dict[str, Any]:
        """The Play tab's three reads as the person (contracts/tournament.md, My matches and the
        summary; My sessions). `state`: `ok`, `signed_out`, `not_a_member` or `down`."""
        if not cookie:
            return {"state": "signed_out"}
        headers = {"host": host, "cookie": cookie}
        paths = ("me/summary", "me/matches", "me/sessions")
        try:
            answers = await asyncio.gather(
                *(
                    self.http.get(f"{self.tournament}/api/tournament/{p}", headers=headers)
                    for p in paths
                )
            )
        except httpx.HTTPError as exc:
            log.info("play tab left without the tournament: %s", exc)
            return {"state": "down"}
        first = answers[0].status_code
        if first in (401, 403):
            return {"state": "signed_out" if first == 401 else "not_a_member"}
        try:
            bodies = [a.raise_for_status().json() for a in answers]
        except (httpx.HTTPError, ValueError) as exc:
            log.info("play tab left without the tournament: %s", exc)
            return {"state": "down"}
        summary, matches, sessions = bodies
        return {
            "state": "ok",
            "summary": summary,
            "matches": matches.get("matches", []),
            "days": sessions.get("days", []),
        }
