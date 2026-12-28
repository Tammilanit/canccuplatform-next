"""The real websocket path, as on the CI stack: a client opens the fake Discord container's app
over TCP and reaches ready."""

from __future__ import annotations

import asyncio
import json
import socket
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from http import HTTPStatus
from typing import Any

import httpx
import pytest
import uvicorn
from lanstage_kit.testing.discord import Intents
from lanstage_kit.testing.discord.server import create_server
from websockets.asyncio.server import ServerConnection, serve
from websockets.http11 import Request, Response

from lanstage_bot.client import DiscordClient
from lanstage_bot.gateway import GatewayClosed
from lanstage_bot.transport import MAX_PAYLOAD, connect_gateway

TOKEN = "fake-shared-token-for-tests-only-0123456789-0123456789"


@pytest.fixture
async def base() -> AsyncIterator[str]:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    env = {
        "LANSTAGE_BOT_APPLICATION_ID": "100000000000000002",
        "LANSTAGE_BOT_TOKEN": TOKEN,
        "LANSTAGE_BOT_CLIENT_SECRET": "secret",
        "LANSTAGE_FAKE_DISCORD_GATEWAY_URL": f"ws://127.0.0.1:{port}/gateway",
    }
    _, app = create_server(env)
    server = uvicorn.Server(
        uvicorn.Config(
            app, host="127.0.0.1", port=port, log_level="warning", ws="websockets-sansio"
        )
    )
    task = asyncio.create_task(server.serve())
    for _ in range(200):
        if server.started:
            break
        await asyncio.sleep(0.01)
    yield f"http://127.0.0.1:{port}"
    server.should_exit = True
    await task


async def test_a_client_reaches_ready_over_a_real_websocket(base: str) -> None:
    async def ignore(event: str, data: dict[str, Any]) -> None:
        return None

    client = DiscordClient(
        "100000000000000002",
        TOKEN,
        http=httpx.AsyncClient(),
        api_url=f"{base}/api/v10",
        connector=connect_gateway,
        intents=Intents.GUILDS,
        on_status=lambda c: None,
        on_dispatch=ignore,
    )
    await client.start()
    for _ in range(300):
        if client.status["status"] == "ready":
            break
        await asyncio.sleep(0.01)
    assert client.status["status"] == "ready"
    async with httpx.AsyncClient() as http:
        assert (await http.get(f"{base}/_fake/sessions")).json() == {"100000000000000002": 1}
    await client.stop()


# The edges the shard relies on, against a plain websockets server so each one is staged exactly:
# a close code reaches the shard, a refused handshake is an OSError, and GUILD_CREATE may pass
# websockets' 1 MiB default, whole or fragmented, up to the gateway's own cap.


@asynccontextmanager
async def plain_server(
    handler: Callable[[ServerConnection], Awaitable[None]],
    process_request: Callable[[ServerConnection, Request], Response | None] | None = None,
) -> AsyncIterator[str]:
    async with serve(
        handler, "127.0.0.1", 0, process_request=process_request, max_size=None
    ) as server:
        port = next(iter(server.sockets)).getsockname()[1]
        yield f"ws://127.0.0.1:{port}/gateway"


async def test_a_close_code_reaches_the_shard_on_recv_and_send() -> None:
    async def close_4004(ws: ServerConnection) -> None:
        await ws.close(4004, "Authentication failed.")

    async with plain_server(close_4004) as url:
        transport = await connect_gateway(url)
        with pytest.raises(GatewayClosed) as on_recv:
            await transport.recv()
        with pytest.raises(GatewayClosed) as on_send:
            await transport.send({"op": 1, "d": None})
    assert on_recv.value.code == 4004
    assert on_send.value.code == 4004


async def test_a_refused_handshake_is_an_oserror() -> None:
    async def never(ws: ServerConnection) -> None:
        raise AssertionError("the handshake was refused; no connection opens")

    def refuse(ws: ServerConnection, request: Request) -> Response:
        return ws.respond(HTTPStatus.FORBIDDEN, "no\n")

    async with plain_server(never, refuse) as url:
        with pytest.raises(OSError, match="gateway refused the connection"):
            await connect_gateway(url)


BIG = 2 * (1 << 20)


@pytest.mark.parametrize("fragments", [1, 64], ids=["one frame", "fragmented"])
async def test_a_message_over_1_mib_arrives(fragments: int) -> None:
    text = json.dumps({"op": 0, "t": "GUILD_CREATE", "d": {"blob": "x" * BIG}})
    step = -(-len(text) // fragments)

    async def send_big(ws: ServerConnection) -> None:
        parts = [text[i : i + step] for i in range(0, len(text), step)]
        await ws.send(parts[0] if fragments == 1 else parts)
        await ws.wait_closed()

    async with plain_server(send_big) as url:
        transport = await connect_gateway(url)
        message = await transport.recv()
        await transport.close()
    assert len(message["d"]["blob"]) == BIG


async def test_a_message_over_the_gateway_cap_closes_the_connection() -> None:
    async def send_huge(ws: ServerConnection) -> None:
        await ws.send("x" * (MAX_PAYLOAD + 1))
        await ws.wait_closed()

    async with plain_server(send_huge) as url:
        transport = await connect_gateway(url)
        with pytest.raises(GatewayClosed) as closed:
            await transport.recv()
    # The client fails the connection itself (1009 sent), so no code came from the other side.
    assert closed.value.code is None
