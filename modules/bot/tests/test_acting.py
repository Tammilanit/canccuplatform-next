"""Acting as the person (contracts/admin.md, The acting token), at the transport (#893 item 2): a
pooled connection the other end closed while idle is tried once more, for the token and for the
module's call, the write keeping its idempotency key; every Unreachable is logged as a warning
with the module, the path and what failed, never the token."""

from __future__ import annotations

import logging
from collections.abc import Callable

import httpx
import pytest
from lanstage_kit import ACTING_HEADER, ServiceIdentity

from lanstage_bot.acting import IDEMPOTENCY_HEADER, ActingClient
from lanstage_bot.framework import Unreachable

KEY = b"bot-tests-service-key-0123456789abcdef"
TOKEN = "acting-token-never-logged"
TOKENS = "/internal/admin/acting-tokens"


class Far:
    """Admin and one module behind a transport that fails the first `drops` requests to a path
    with `error`, as a pooled connection closed under the request does."""

    def __init__(self, error: Callable[[httpx.Request], Exception] | None, drops: dict[str, int]):
        self.error = error
        self.drops = dict(drops)
        self.seen: list[httpx.Request] = []
        self.module_status = 200

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.seen.append(request)
        path = request.url.path
        if self.error is not None and self.drops.get(path, 0) > 0:
            self.drops[path] -= 1
            raise self.error(request)
        if path == TOKENS:
            return httpx.Response(201, json={"token": TOKEN})
        if self.module_status != 200:
            return httpx.Response(self.module_status, json={"error": {"code": "x", "message": ""}})
        return httpx.Response(200, json={"ok": True})

    def to(self, path: str) -> list[httpx.Request]:
        return [r for r in self.seen if r.url.path == path]


def client(far: Far) -> ActingClient:
    http = httpx.AsyncClient(transport=httpx.MockTransport(far))
    return ActingClient(
        "http://admin", ServiceIdentity("bot", KEY), b"admin-key", http, lambda m: f"http://{m}"
    )


async def call(acting: ActingClient, method: str = "POST") -> object:
    return await acting.call(
        tenant="ev-a",
        host="a.example.test",
        discord_user_id="100000000000000001",
        module="moments",
        method=method,
        path="/api/moments/announcements",
        json={"title": "Doors open"} if method == "POST" else None,
        idempotency_key="interaction-1",
    )


def closed(request: httpx.Request) -> Exception:
    return httpx.RemoteProtocolError("Server disconnected without sending a response.")


def refused(request: httpx.Request) -> Exception:
    return httpx.ConnectError("connection refused", request=request)


@pytest.mark.parametrize(
    ("error", "method"), [(closed, "GET"), (refused, "GET"), (closed, "PUT"), (refused, "POST")]
)
async def test_a_dropped_connection_to_the_module_is_tried_once_more(
    error: Callable[[httpx.Request], Exception], method: str
) -> None:
    far = Far(error, {"/api/moments/announcements": 1})
    assert await call(client(far), method) == {"ok": True}
    tries = far.to("/api/moments/announcements")
    assert len(tries) == 2
    # The write is the same write: its idempotency key and its token are the same both times.
    assert {r.headers[IDEMPOTENCY_HEADER] for r in tries} == {"interaction-1"}
    assert {r.headers[ACTING_HEADER] for r in tries} == {TOKEN}
    assert len(far.to(TOKENS)) == 1


async def test_a_post_the_module_may_have_taken_is_not_sent_again() -> None:
    """A connection that closed without an answer may have carried the write, and not every
    module keeps the idempotency key (Screen's ticker windows do not): one window, not two."""
    far = Far(closed, {"/api/moments/announcements": 1})
    with pytest.raises(Unreachable):
        await call(client(far), "POST")
    assert len(far.to("/api/moments/announcements")) == 1


async def test_a_dropped_connection_to_admin_is_tried_once_more() -> None:
    far = Far(closed, {TOKENS: 1})
    assert await call(client(far)) == {"ok": True}
    assert len(far.to(TOKENS)) == 2


async def test_a_second_drop_is_unreachable_and_logged_without_the_token(
    caplog: pytest.LogCaptureFixture,
) -> None:
    far = Far(closed, {"/api/moments/announcements": 2})
    with caplog.at_level(logging.WARNING, "lanstage_bot.acting"), pytest.raises(Unreachable):
        await call(client(far), "GET")
    assert len(far.to("/api/moments/announcements")) == 2
    [record] = [r for r in caplog.records if r.levelno == logging.WARNING]
    said = record.getMessage()
    assert "moments" in said and "/api/moments/announcements" in said
    assert "RemoteProtocolError" in said
    assert TOKEN not in said and "admin-key" not in said


async def test_admin_unreachable_is_logged_with_its_path(caplog: pytest.LogCaptureFixture) -> None:
    far = Far(refused, {TOKENS: 2})
    with caplog.at_level(logging.WARNING, "lanstage_bot.acting"), pytest.raises(Unreachable):
        await call(client(far))
    [record] = [r for r in caplog.records if r.levelno == logging.WARNING]
    said = record.getMessage()
    assert "admin" in said and TOKENS in said and "ConnectError" in said


async def test_a_timeout_after_sending_is_not_sent_again(caplog: pytest.LogCaptureFixture) -> None:
    """The module may be working on it: a second try would only spend the 10 s again."""

    def slow(request: httpx.Request) -> Exception:
        return httpx.ReadTimeout("timed out", request=request)

    far = Far(slow, {"/api/moments/announcements": 1})
    with caplog.at_level(logging.WARNING, "lanstage_bot.acting"), pytest.raises(Unreachable):
        await call(client(far))
    assert len(far.to("/api/moments/announcements")) == 1
    assert "ReadTimeout" in caplog.records[-1].getMessage()


async def test_a_module_error_is_unreachable_and_logged_with_its_status(
    caplog: pytest.LogCaptureFixture,
) -> None:
    far = Far(None, {})
    far.module_status = 503
    with caplog.at_level(logging.WARNING, "lanstage_bot.acting"), pytest.raises(Unreachable):
        await call(client(far))
    assert len(far.to("/api/moments/announcements")) == 1
    [record] = [r for r in caplog.records if r.levelno == logging.WARNING]
    said = record.getMessage()
    assert "moments" in said and "/api/moments/announcements" in said and "503" in said
    assert TOKEN not in said


async def test_admin_down_is_a_warning_not_a_refusal(caplog: pytest.LogCaptureFixture) -> None:
    """A short admin outage (5xx) is not the bot's setup: logged as unreachable, as a module's."""

    def down(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, json={"error": {"code": "unavailable", "message": ""}})

    http = httpx.AsyncClient(transport=httpx.MockTransport(down))
    acting = ActingClient("http://admin", ServiceIdentity("bot", KEY), b"admin-key", http)
    with caplog.at_level(logging.WARNING, "lanstage_bot.acting"), pytest.raises(Unreachable):
        await call(acting)
    [record] = caplog.records
    assert record.levelno == logging.WARNING
    said = record.getMessage()
    assert "admin" in said and TOKENS in said and "HTTP 503" in said and "refused" not in said
