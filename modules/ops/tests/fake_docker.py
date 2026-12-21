"""A Docker Engine API stand-in on httpx's MockTransport: the containers it knows, and every
request the sidecar made, so a test sees what reached the socket."""

from __future__ import annotations

import json
import struct
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import parse_qs

import httpx


@dataclass
class Box:
    id: str
    labels: dict[str, str]
    state: str = "running"
    health: str | None = "healthy"
    log: list[tuple[int, str]] = field(default_factory=list)  # (stream 1|2, line)


def frames(log: list[tuple[int, str]]) -> bytes:
    """Docker's multiplexed log stream: an 8-byte header (stream, 0, 0, 0, size) per frame."""
    out = b""
    for stream, line in log:
        payload = (line + "\n").encode()
        out += struct.pack(">BxxxI", stream, len(payload)) + payload
    return out


@dataclass
class FakeDocker:
    boxes: list[Box] = field(default_factory=list)
    seen: list[tuple[str, str]] = field(default_factory=list)
    restarted: list[str] = field(default_factory=list)

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self.handle)

    def _box(self, ident: str) -> Box | None:
        return next((b for b in self.boxes if b.id == ident), None)

    def handle(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        self.seen.append((request.method, path))
        if request.method == "GET" and path == "/containers/json":
            query = parse_qs(request.url.query.decode())
            wanted = json.loads(query["filters"][0])["label"]
            pairs = [w.split("=", 1) for w in wanted]
            found = [b for b in self.boxes if all(b.labels.get(k) == v for k, v in pairs)]
            if query.get("all") != ["1"]:  # Docker lists only running containers without it
                found = [b for b in found if b.state == "running"]
            return httpx.Response(200, json=[{"Id": b.id, "Labels": b.labels} for b in found])
        parts = path.strip("/").split("/")
        box = self._box(parts[1]) if len(parts) >= 2 else None
        if box is None:
            return httpx.Response(404, json={"message": "no such container"})
        if request.method == "GET" and parts[2:] == ["json"]:
            return httpx.Response(200, json=self.inspected(box))
        if request.method == "POST" and parts[2:] == ["restart"]:
            self.restarted.append(box.id)
            return httpx.Response(204)
        if request.method == "GET" and parts[2:] == ["logs"]:
            return httpx.Response(200, content=frames(box.log))
        return httpx.Response(500, json={"message": "the fake does not know this call"})

    @staticmethod
    def inspected(box: Box) -> dict[str, Any]:
        state: dict[str, Any] = {
            "Status": box.state,
            "StartedAt": "2026-12-21T09:00:00.123456789Z",
        }
        if box.health:
            state["Health"] = {"Status": box.health}
        return {
            "Id": box.id,
            "RestartCount": 0,
            "State": state,
            "Config": {
                "Labels": box.labels,
                "Image": "lanstage-" + box.labels.get("lanstage.part", "x"),
            },
        }


def part(
    name: str,
    project: str = "lanstage",
    ident: str | None = None,
    state: str = "running",
    oneoff: bool = False,
) -> Box:
    labels = {
        "lanstage.part": name,
        "com.docker.compose.project": project,
        "com.docker.compose.oneoff": str(oneoff),  # Compose writes "True" or "False"
    }
    return Box(ident or f"{project}-{name}-id", labels, state=state)
