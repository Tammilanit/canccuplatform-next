"""An in-process S3-compatible bucket for the tests: an `httpx.MockTransport` handler, no network.

It keeps objects in memory and records every request, so a test can say what the bucket saw.
`fail` and `etag` let a test make the bucket refuse a step or answer a wrong copy.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from urllib.parse import unquote, urlsplit

import httpx


@dataclass
class Seen:
    method: str
    url: str
    host: str
    key: str
    sni: str | None


@dataclass
class FakeS3:
    bucket: str = "events"
    path_style: bool = True
    objects: dict[str, bytes] = field(default_factory=dict)
    seen: list[Seen] = field(default_factory=list)
    fail: dict[str, int] = field(default_factory=dict)
    """Method → status the bucket answers instead (403, 404 for NoSuchBucket, 500…)."""
    etag: str | None = None
    """An ETag to answer every PUT with instead of the body's MD5."""
    size_offset: int = 0
    """Added to the size a HEAD answers: a short or long copy."""
    down: bool = False
    hook: object = None
    """Called with the method before the bucket answers (a test's race)."""

    def _key(self, request: httpx.Request) -> str:
        path = unquote(urlsplit(str(request.url)).path).lstrip("/")
        if self.path_style:
            bucket, _, key = path.partition("/")
            assert bucket == self.bucket, f"path-style bucket {bucket!r}"
            return key
        return path

    async def handler(self, request: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("bucket down", request=request)
        key = self._key(request)
        body = await request.aread() if request.method == "PUT" else b""
        self.seen.append(
            Seen(
                request.method,
                str(request.url),
                request.headers.get("host", ""),
                key,
                request.extensions.get("sni_hostname"),
            )
        )
        if callable(self.hook):
            await self.hook(request.method)
        status = self.fail.get(request.method)
        if status == 404:
            return httpx.Response(404, text="<Error><Code>NoSuchBucket</Code></Error>")
        if status:
            return httpx.Response(status, text="<Error><Code>AccessDenied</Code></Error>")
        if request.method == "PUT":
            self.objects[key] = body
            etag = self.etag or hashlib.md5(body, usedforsecurity=False).hexdigest()
            return httpx.Response(200, headers={"ETag": f'"{etag}"'})
        if request.method == "HEAD":
            if key not in self.objects:
                return httpx.Response(404)
            size = len(self.objects[key]) + self.size_offset
            return httpx.Response(200, headers={"Content-Length": str(size)})
        if request.method == "DELETE":
            self.objects.pop(key, None)
            return httpx.Response(204)
        if request.method == "GET":
            if key not in self.objects:
                return httpx.Response(404, text="<Error><Code>NoSuchKey</Code></Error>")
            return httpx.Response(200, content=self.objects[key])
        return httpx.Response(405)

    def client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(transport=httpx.MockTransport(self.handler))

    def methods(self) -> list[str]:
        return [s.method for s in self.seen]
