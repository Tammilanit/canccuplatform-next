"""Screen's pictures as admin reads them for a picture setting (#1707): `GET
/internal/screen/images` (the event's newest images), `/internal/screen/images/{id}` (one image's
bytes) and `/internal/screen/assets/{id}` (one asset), each for the `tenant_id` it names, as Screen
answers under the event's row security: another event's asset is not found."""

from __future__ import annotations

from dataclasses import dataclass, field
from urllib.parse import unquote

import httpx

PNG = b"\x89PNG\r\n\x1a\nfake"


def _asset(asset_id: str, title: str, kind: str = "image") -> dict[str, str]:
    return {"id": asset_id, "title": title, "kind": kind}


@dataclass
class FakePictures:
    by_event: dict[str, list[dict[str, str]]] = field(
        default_factory=lambda: {
            "demo": [
                _asset("as_poster", "poster-final.png"),
                _asset("as_sunset", "sunset.png"),
                _asset("as_clip", "intro.mp4", "video"),
            ],
            "other": [_asset("as_secret", "other-event-secret.png")],
        }
    )

    def _found(self, tenant: str, asset_id: str) -> dict[str, str] | None:
        return next((a for a in self.by_event.get(tenant, []) if a["id"] == asset_id), None)

    def handler(self, request: httpx.Request) -> httpx.Response:
        tenant = request.url.params.get("tenant_id", "")
        path = request.url.path
        missing = httpx.Response(404, json={"error": {"code": "not_found", "message": path}})
        if path == "/internal/screen/images":
            images = [
                {"id": a["id"], "title": a["title"], "url": f"/api/screen/files/{a['id']}.png"}
                for a in self.by_event.get(tenant, [])
                if a["kind"] == "image"
            ]
            return httpx.Response(200, json={"images": images})
        # As Screen's router reads it: the id is the last raw segment, decoded only after routing,
        # so an escaped `/` or `#` stays inside the id instead of naming another asset.
        asset_id = unquote(request.url.raw_path.decode().split("?", 1)[0].rsplit("/", 1)[-1])
        found = self._found(tenant, asset_id)
        if found is None:
            return missing
        if path.startswith("/internal/screen/assets/"):
            return httpx.Response(200, json={**found, "url": f"/api/screen/files/{asset_id}"})
        if found["kind"] != "image":
            return missing
        return httpx.Response(200, content=PNG, headers={"content-type": "image/png"})
