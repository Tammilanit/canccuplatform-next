"""The access log as the modules run it: uvicorn with `log_config=None` under `create_logger`."""

from __future__ import annotations

import asyncio
import json
import logging
import socket
from collections.abc import Iterator

import pytest
import uvicorn
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import PlainTextResponse
from starlette.routing import Route
from uvicorn.logging import AccessFormatter

from lanstage_kit import JsonFormatter, create_logger


@pytest.fixture
def restored_logging() -> Iterator[None]:
    """`create_logger` sets up the process-wide root logger; give the other tests theirs back."""
    root = logging.getLogger()
    access = logging.getLogger("uvicorn.access")
    level, filters = root.level, list(access.filters)
    yield
    root.handlers[:] = [h for h in root.handlers if not isinstance(h.formatter, JsonFormatter)]
    root.setLevel(level)
    access.filters[:] = filters


async def callback(request: Request) -> PlainTextResponse:
    return PlainTextResponse("signed in")


async def _get(port: int) -> bytes:
    # A bare request: an HTTP client would log the URL itself, which is not the line here.
    reader, writer = await asyncio.open_connection("127.0.0.1", port)
    target = "/auth/callback?code=oauth-code-1&state=state-2"
    writer.write(f"GET {target} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n".encode())
    try:
        return await reader.read()
    finally:
        writer.close()


async def test_the_access_log_keeps_the_path_and_drops_the_query(
    restored_logging: None, capsys: pytest.CaptureFixture[str]
) -> None:
    create_logger("admin")
    # Bound and listening before uvicorn starts, so the request below need not wait for it.
    listening = socket.create_server(("127.0.0.1", 0))
    port = listening.getsockname()[1]
    app = Starlette(routes=[Route("/auth/callback", callback)])
    # As the modules' main runs it: no uvicorn log config, the access log on.
    server = uvicorn.Server(uvicorn.Config(app, log_config=None))
    serving = asyncio.create_task(server.serve(sockets=[listening]))
    try:
        # Bounded: the socket accepts before uvicorn serves, so a server that fails to start
        # would leave the read waiting for CI's global timeout (#1343).
        answer = await asyncio.wait_for(_get(port), timeout=30)
        assert answer.startswith(b"HTTP/1.1 200")
    finally:
        server.should_exit = True
        await serving
        listening.close()

    out = capsys.readouterr().out
    assert "oauth-code-1" not in out
    assert "state-2" not in out
    # The request is still logged, with its path, so the access log keeps its use.
    messages = [json.loads(line)["message"] for line in out.splitlines()]
    access = [message for message in messages if "/auth/callback" in message]
    assert len(access) == 1
    assert '"GET /auth/callback HTTP/1.1" 200' in access[0]


def test_uvicorns_own_access_formatter_still_formats_a_filtered_line(
    restored_logging: None,
) -> None:
    """The filter stays on `uvicorn.access` for the process, and uvicorn's own AccessFormatter
    (a default `log_config`) unpacks the record's five arguments (#1343)."""
    create_logger("admin")
    record = logging.LogRecord(
        "uvicorn.access",
        logging.INFO,
        __file__,
        1,
        '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:5000", "GET", "/auth/callback?code=oauth-code-1", "1.1", 200),
        None,
    )
    assert logging.getLogger("uvicorn.access").filter(record)
    formatter = AccessFormatter('%(client_addr)s - "%(request_line)s" %(status_code)s')
    line = formatter.format(record)
    assert "oauth-code-1" not in line and "GET /auth/callback HTTP/1.1" in line
