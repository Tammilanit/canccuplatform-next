"""The restart guard's reads (fix_clients.on_air, #1470): the part an automatic restart brings
back is still read, and only its failure to answer counts as nothing. "Down" is only admin's
2-second health probe failing; a Moments that misses it may still answer with an emergency on
air."""

from __future__ import annotations

from typing import Any

import httpx
import pytest
from lanstage_kit import KitError, ServiceIdentity

from lanstage_admin.fix_clients import FixClients

EMERGENCY = {"emergency": {"title": "Evacuate"}, "takeovers": []}
SESSION = {"phase": {"kind": "match", "session": {"name": "Final"}}}


def clients(answers: dict[str, Any]) -> FixClients:
    """`answers` by module: the JSON it answers, None for a 503, or a whole response."""

    def handle(request: httpx.Request) -> httpx.Response:
        found = answers[request.url.host]
        if isinstance(found, httpx.Response):
            return found
        return httpx.Response(503) if found is None else httpx.Response(200, json=found)

    http = httpx.AsyncClient(transport=httpx.MockTransport(handle))
    urls = {m: f"http://{m}" for m in ("moments", "tournament")}
    return FixClients(urls, ServiceIdentity("admin", b"k" * 32), http)


async def test_a_down_part_that_still_answers_is_counted() -> None:
    c = clients({"moments": EMERGENCY, "tournament": {}})
    assert await c.on_air("demo", down="moments") == ["an emergency: Evacuate"]
    c = clients({"moments": {}, "tournament": SESSION})
    running = await c.on_air("demo", down="tournament")
    assert running == ["a tournament session on the screens: Final (match)"]


async def test_only_the_down_part_s_unread_counts_as_nothing() -> None:
    c = clients({"moments": None, "tournament": SESSION})
    running = await c.on_air("demo", down="moments")
    assert running == ["a tournament session on the screens: Final (match)"]
    assert await clients({"moments": EMERGENCY, "tournament": None}).on_air(
        "demo", down="tournament"
    ) == ["an emergency: Evacuate"]
    with pytest.raises(KitError):
        await clients({"moments": None, "tournament": {}}).on_air("demo", down="tournament")
    with pytest.raises(KitError):
        await clients({"moments": None, "tournament": {}}).on_air("demo")


@pytest.mark.parametrize(
    "garbled",
    [
        httpx.Response(200, text="<html>proxy</html>"),
        httpx.Response(200, json=["not", "an object"]),
        # Falsy bodies too: none of them may read as "nothing on air" (#1538).
        httpx.Response(200, json=[]),
        httpx.Response(200, content=b"null"),
        httpx.Response(200, json=False),
        httpx.Response(200, json=0),
    ],
)
async def test_a_200_that_is_no_json_object_is_no_answer(garbled: httpx.Response) -> None:
    # A KitError, so live_work counts the event unread and holds the restart (#1480), where a
    # JSONDecodeError or AttributeError would abort the whole fix round.
    with pytest.raises(KitError):
        await clients({"moments": garbled, "tournament": {}}).on_air("demo")
    assert await clients({"moments": garbled, "tournament": SESSION}).on_air(
        "demo", down="moments"
    ) == ["a tournament session on the screens: Final (match)"]
