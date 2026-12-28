"""A setting that is a picture from Screen's Content (`format: picture`, #1707; contracts/admin.md,
Settings): the value stays the asset's id, and the form picks it by looking at it.

The pictures are Screen's, read as admin's service on Screen's internal paths for the event of the
request (contracts/screen.md, Internal), so Screen's row security keeps every read inside the
event: another event's picture is not found. Admin reads them only for someone who may write the
settings, and checks a changed value against them before it saves, so another event's picture, or
a video, is never accepted. Upload is Screen's own (`POST /api/screen/assets` from the browser, as
the person), so its right is Screen's `screen.content.write`.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import quote

import httpx
from lanstage_kit import KitError, ServiceIdentity

from .declarations import Setting
from .parts_api import PartsApi
from .service import BadSettings

PICTURE = "picture"
UPLOAD_RIGHT = "screen.content.write"
# A form never waits long on Screen: silent, it keeps the value as it is and says so.
SCREEN_WAIT_S = 2.0


class ScreenSilent(KitError):
    def __init__(self) -> None:
        super().__init__(
            "Screen didn't answer, so the picture can't be checked",
            status=503,
            code="screen_unavailable",
        )


@dataclass(frozen=True)
class Picture:
    id: str
    title: str


@dataclass(frozen=True)
class PictureChoice:
    """What a picture field draws: the event's pictures (None: Screen did not answer), the names
    of chosen ids outside that list, where each picture's file is (`href`/<id>), and whether the
    person may upload. `readable` False: a reader without the write right, for whom nothing is
    read."""

    pictures: tuple[Picture, ...] | None
    href: str = ""
    known: Mapping[str, str] = field(default_factory=dict)
    upload: bool = False
    readable: bool = True

    def name(self, asset_id: str) -> str | None:
        """The picture's name, or None when Screen answered and it is not there (gone)."""
        listed = {p.id: p.title for p in self.pictures or ()}
        return listed.get(asset_id) or self.known.get(asset_id)


UNREAD = PictureChoice(None, readable=False)


def picture_settings(declared: list[Setting]) -> list[Setting]:
    return [s for s in declared if s.format == PICTURE]


class ScreenPictures:
    def __init__(self, url: str | None, http: httpx.AsyncClient, identity: ServiceIdentity) -> None:
        self.url = url.rstrip("/") if url else None
        self.http = http
        self.identity = identity

    @classmethod
    def of(cls, parts: PartsApi | None, identity: ServiceIdentity) -> ScreenPictures:
        if parts is None:
            return cls(None, httpx.AsyncClient(), identity)
        return cls(parts.urls.get("screen"), parts.http, identity)

    async def _get(self, path: str, tenant: str) -> httpx.Response:
        """Screen's answer; ScreenSilent when there is none, or none that says found or not."""
        if self.url is None:
            raise ScreenSilent()
        try:
            response = await self.http.get(
                f"{self.url}{path}",
                params={"tenant_id": tenant},
                headers=self.identity.headers("screen"),
                timeout=SCREEN_WAIT_S,
            )
        except httpx.HTTPError as exc:
            raise ScreenSilent() from exc
        if not response.is_success and response.status_code != 404:
            raise ScreenSilent()
        return response

    async def _get_asset(self, base: str, asset_id: str, tenant: str) -> httpx.Response:
        # The id is one escaped segment: unescaped, httpx reads `as_poster#x` as `as_poster` with a
        # fragment and folds `x/../as_poster` to `as_poster`, so a value that names no asset would
        # pass the save check as another picture (#1711).
        return await self._get(f"{base}/{quote(asset_id, safe='')}", tenant)

    async def listed(self, tenant: str) -> tuple[Picture, ...] | None:
        """The event's pictures, newest first, as Screen's picker lists them; None when silent."""
        try:
            answer = (await self._get("/internal/screen/images", tenant)).json()
            return tuple(Picture(str(i["id"]), str(i["title"])) for i in answer["images"])
        except ScreenSilent, ValueError, KeyError, TypeError:
            return None

    async def one(self, tenant: str, asset_id: str) -> Picture | None:
        """The event's picture of that id, or None when there is none (or it is no picture)."""
        response = await self._get_asset("/internal/screen/assets", asset_id, tenant)
        if response.status_code == 404:
            return None
        try:
            answer = response.json()
        except ValueError as exc:
            raise ScreenSilent() from exc
        if not isinstance(answer, dict) or answer.get("kind") != "image":
            return None
        return Picture(asset_id, str(answer.get("title") or asset_id))

    async def file(self, tenant: str, asset_id: str) -> httpx.Response | None:
        """The picture's bytes with their type, or None when the event has no such picture."""
        response = await self._get_asset("/internal/screen/images", asset_id, tenant)
        return None if response.status_code == 404 else response

    async def choice(
        self, tenant: str, chosen: list[str], href: str, upload: bool
    ) -> PictureChoice:
        """The field's pictures, and the name of each chosen id the list does not hold (an older
        picture than the list reaches); an id Screen does not find is gone."""
        listed = await self.listed(tenant)
        known: dict[str, str] = {}
        if listed is not None:
            ids = {p.id for p in listed}
            for asset_id in {c for c in chosen if c and c not in ids}:
                try:
                    found = await self.one(tenant, asset_id)
                except ScreenSilent:
                    continue
                if found is not None:
                    known[asset_id] = found.title
        return PictureChoice(listed, href, known, upload)

    async def check(
        self,
        tenant: str,
        declared: list[Setting],
        values: Mapping[str, Any],
        stored: Mapping[str, Any],
    ) -> None:
        """Refuses a changed picture that is not one of this event's (BadSettings) or that Screen
        could not confirm (ScreenSilent). An unchanged value passes, so a gone picture never stops
        a save of the other settings."""
        for s in picture_settings(declared):
            value = values.get(s.key)
            if not isinstance(value, str) or not value or value == stored.get(s.key):
                continue
            if await self.one(tenant, value) is None:
                raise BadSettings(f"{s.key} must be a picture from Content")
