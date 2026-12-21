"""Admin's reads of the other parts for the control center and the crew desk (#744): each as admin's
service, all at once, and None for a part that does not answer in time or answers nonsense (E2)."""

from __future__ import annotations

import asyncio

import httpx
from fakes import FakeParts
from lanstage_kit import ServiceIdentity

from lanstage_admin.parts_api import PARTS, PartsApi

IDENTITY = ServiceIdentity("admin", b"admin-tests-service-key-0123456789ab")


def api(parts: FakeParts, handler: object = None) -> PartsApi:
    transport = httpx.MockTransport(handler or parts.handler)  # type: ignore[arg-type]
    return PartsApi(
        {m: f"http://{m}" for m in PARTS}, httpx.AsyncClient(transport=transport), IDENTITY, 0.2
    )


async def test_reads_every_part_for_the_event() -> None:
    parts = FakeParts()
    reads = await api(parts).read("demo")
    assert reads.items is not None and [i["id"] for i in reads.items][:2] == ["doors", "group"]
    assert reads.status["screen"] == {"devices": 8, "online": 7}
    assert reads.checked_in == 84
    assert {q.url.params["tenant_id"] for q in parts.seen} == {"demo"}
    assert all(q.headers["x-lanstage-service"] for q in parts.seen)


async def test_a_part_down_or_refusing_or_slow_reads_none() -> None:
    parts = FakeParts(down={"pizza", "notify"})
    parts.status.pop("moments")  # 404
    reads = await api(parts).read("demo")
    assert reads.status["pizza"] is None and reads.status["moments"] is None
    assert reads.checked_in is None
    assert reads.status["screen"] is not None

    async def slow(request: httpx.Request) -> httpx.Response:
        await asyncio.sleep(1)
        return httpx.Response(200, json={})

    loop = asyncio.get_running_loop()
    start = loop.time()
    reads = await api(parts, slow).read("demo")
    assert loop.time() - start < 0.9  # all at once, each within its wait
    assert reads.items is None and set(reads.status.values()) == {None}


async def test_a_part_without_an_address_reads_none() -> None:
    parts = FakeParts()
    client = httpx.AsyncClient(transport=httpx.MockTransport(parts.handler))
    reads = await PartsApi({"screen": "http://screen"}, client, IDENTITY).read("demo")
    assert reads.status["screen"] is not None
    assert reads.items is None and reads.status["pizza"] is None
