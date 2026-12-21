"""The fence around the Docker socket (D10 B, contracts/ops.md).

This container holds the socket, which can do anything to the host; the fence is what makes it
safe to hold. Every request to the Docker Engine API goes through `DockerApi.call`, which knows
exactly four calls: list containers by the `lanstage.part` label, inspect one, restart one, and
read one's last log lines. Anything else is refused before it reaches the socket. Every call on a
container first finds it by its part name and checks, on its own inspect, that it carries the
`lanstage.part` label of that name and belongs to this stack's Compose project (another stack on
the same host is not ours), so an id never comes from a caller.
"""

from __future__ import annotations

import json
import re
import struct
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode

import httpx
from lanstage_kit import KitError

PART_LABEL = "lanstage.part"
PROJECT_LABEL = "com.docker.compose.project"
ONEOFF_LABEL = "com.docker.compose.oneoff"
PART_RE = re.compile(r"[a-z][a-z0-9-]{0,39}")
_ID = r"[A-Za-z0-9_.-]+"
ALLOWED = (
    ("GET", re.compile(r"/containers/json\?all=1&filters=[^&]+")),
    ("GET", re.compile(rf"/containers/{_ID}/json")),
    ("POST", re.compile(rf"/containers/{_ID}/restart\?t=[0-9]+")),
    ("GET", re.compile(rf"/containers/{_ID}/logs\?stdout=1&stderr=1&timestamps=1&tail=[0-9]+")),
)
RESTART_GRACE_S = 10  # what `docker restart` gives a part to stop before it is killed
MAX_LINES = 200


class Refused(KitError):
    """A Docker call outside the fence: a bug in this module, never a caller's input."""

    status = 500
    code = "internal_error"


class NotAPart(KitError):
    status = 404
    code = "not_a_part"

    def __init__(self) -> None:
        super().__init__("no part of this stack by that name")


class DockerUnavailable(KitError):
    status = 503
    code = "docker_unavailable"

    def __init__(self) -> None:
        super().__init__("the container runtime did not answer")


@dataclass(frozen=True)
class Line:
    at: str | None
    text: str


def _ids(path: str) -> str:
    return path.split("/")[2]


class DockerApi:
    def __init__(self, http: httpx.AsyncClient, project: str) -> None:
        self.http = http
        self.project = project

    async def call(self, method: str, path: str) -> httpx.Response:
        if ".." in path or not any(
            method == m and pattern.fullmatch(path) for m, pattern in ALLOWED
        ):
            raise Refused(f"{method} {path.split('?')[0]} is outside the fence")
        try:
            response = await self.http.request(method, path, timeout=RESTART_GRACE_S + 20)
        except httpx.HTTPError as exc:
            raise DockerUnavailable() from exc
        if response.status_code == 404:
            raise NotAPart()
        if response.status_code >= 400:
            raise DockerUnavailable()
        return response

    async def ids(self, part: str) -> list[str]:
        """The containers of this stack labelled as `part`, in every state: without `all` Docker
        lists only running ones, and a stopped part is the one most in need of Restart and Logs.
        A `compose run` container carries the part's labels too and is left out, so a stale one
        never makes the part look scaled."""
        labels = [
            f"{PART_LABEL}={part}",
            f"{PROJECT_LABEL}={self.project}",
            f"{ONEOFF_LABEL}=False",
        ]
        query = urlencode({"all": "1", "filters": json.dumps({"label": labels})})
        found = (await self.call("GET", f"/containers/json?{query}")).json()
        return [str(c["Id"]) for c in found if isinstance(c, dict) and "Id" in c]

    async def inspect(self, part: str) -> dict[str, Any]:
        if not PART_RE.fullmatch(part):
            raise NotAPart()
        ids = await self.ids(part)
        if len(ids) != 1:
            raise NotAPart()  # none, or two (a scaled part): never guess which one
        found: dict[str, Any] = (await self.call("GET", f"/containers/{ids[0]}/json")).json()
        labels = (found.get("Config") or {}).get("Labels") or {}
        if labels.get(PART_LABEL) != part or labels.get(PROJECT_LABEL) != self.project:
            raise NotAPart()
        return found

    async def restart(self, part: str) -> dict[str, Any]:
        found = await self.inspect(part)
        await self.call("POST", f"/containers/{found['Id']}/restart?t={RESTART_GRACE_S}")
        return await self.inspect(part)

    async def logs(self, part: str, lines: int) -> list[Line]:
        found = await self.inspect(part)
        tail = max(1, min(lines, MAX_LINES))
        path = f"/containers/{found['Id']}/logs?stdout=1&stderr=1&timestamps=1&tail={tail}"
        raw = (await self.call("GET", path)).content
        return [_line(text) for text in demux(raw)][-tail:]

    async def ping(self) -> None:
        """For /health: the fence's list call, which proves the socket answers."""
        await self.ids("ops-health-probe")


def demux(raw: bytes) -> list[str]:
    """Docker's log stream for a container without a TTY: frames of an 8-byte header (stream,
    three zero bytes, a big-endian size) and the payload. With a TTY it is plain text."""
    if not raw or raw[0] not in (0, 1, 2) or raw[1:4] != b"\0\0\0":
        text = raw.decode("utf-8", "replace")
    else:
        chunks, at = [], 0
        while at + 8 <= len(raw):
            (size,) = struct.unpack(">I", raw[at + 4 : at + 8])
            chunks.append(raw[at + 8 : at + 8 + size])
            at += 8 + size
        text = b"".join(chunks).decode("utf-8", "replace")
    return [line for line in text.splitlines() if line]


_STAMP = re.compile(r"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(\.\d+)?Z ")


def _line(text: str) -> Line:
    stamp = _STAMP.match(text)
    if stamp is None:
        return Line(None, text)
    return Line(stamp.group(1) + "Z", text[stamp.end() :])
