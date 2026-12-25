"""Now's reads of the other modules over HTTP (now_sources.NowReader): each as the person reads it
on the event's hostname, the games' hot game as a module, and a module that does not answer as
None, so its box is left out (#1557, E2)."""

from __future__ import annotations

from typing import Any

import httpx
from lanstage_kit import ServiceIdentity

from lanstage_notify.now_sources import NowReader

HOST = "a.example.test"
COOKIE = "lanstage_session=s"


def reader(answer: Any, seen: list[httpx.Request]) -> NowReader:
    def handle(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        out: httpx.Response = answer(request)
        return out

    return NowReader(
        http=httpx.AsyncClient(transport=httpx.MockTransport(handle)),
        identity=ServiceIdentity("notify", b"k" * 32),
    )


async def test_the_screen_is_read_for_the_place_and_a_place_gone_falls_back_to_the_first() -> None:
    seen: list[httpx.Request] = []

    def answer(request: httpx.Request) -> httpx.Response:
        if request.url.params.get("zone") == "gone":
            return httpx.Response(404, json={"error": {"code": "not_found"}})
        return httpx.Response(200, json={"zone": {"key": "main", "name": "Main"}, "regions": []})

    r = reader(answer, seen)
    view = await r.screen_now(HOST, COOKIE, "203.0.113.9", "hall-b")
    assert view is not None and view["zone"]["key"] == "main"
    assert seen[0].url.path == "/api/screen/now" and seen[0].url.params["zone"] == "hall-b"
    assert seen[0].headers["host"] == HOST and seen[0].headers["cookie"] == COOKIE
    assert seen[0].headers["x-forwarded-for"] == "203.0.113.9"
    seen.clear()
    assert await r.screen_now(HOST, None, None, "gone") is not None
    assert [s.url.params.get("zone") for s in seen] == ["gone", None]
    assert "cookie" not in seen[0].headers


async def test_a_screen_that_does_not_answer_is_none() -> None:
    seen: list[httpx.Request] = []
    r = reader(lambda request: httpx.Response(502), seen)
    assert await r.screen_now(HOST, None, None, None) is None
    assert "zone" not in seen[0].url.params


async def test_the_pizza_orders_are_read_as_the_person() -> None:
    seen: list[httpx.Request] = []
    order = {"id": "or_1", "state": "open"}
    r = reader(lambda request: httpx.Response(200, json={"orders": [order, "junk"]}), seen)
    assert await r.pizza_orders(HOST, COOKIE, None) == [order]
    assert seen[0].url.path == "/api/pizza/orders"
    r = reader(lambda request: httpx.Response(403, json={"error": {"code": "x"}}), seen)
    assert await r.pizza_orders(HOST, None, None) is None


async def test_a_summary_is_its_cards_and_a_refusal_is_none_of_them() -> None:
    seen: list[httpx.Request] = []
    card = {"key": "k", "at": None, "title": "Your pizza", "text": "On the way", "url": "/pizza/"}
    body = {"next": None, "cards": [card, {"title": 3}, "junk"]}
    r = reader(lambda request: httpx.Response(200, json=body), seen)
    assert await r.summary("tournament", HOST, COOKIE, "fi") == [card]
    assert seen[0].url.path == "/api/tournament/me/summary"
    assert seen[0].url.params["lang"] == "fi"  # the reader's language (#1604)
    assert seen[0].url.host == "tournament"
    for status in (401, 403):
        r = reader(lambda request, s=status: httpx.Response(s, json={"error": {}}), seen)
        assert await r.summary("pizza", HOST, COOKIE, "en") == []
    r = reader(lambda request: httpx.Response(500), seen)
    assert await r.summary("pizza", HOST, COOKIE, "en") is None


async def test_the_hot_game_is_the_newest_surge_read_as_a_module() -> None:
    seen: list[httpx.Request] = []
    surge = {"game": {"id": "g1", "name": "Space Pilots"}, "players": 9}
    r = reader(lambda request: httpx.Response(200, json={"surges": [surge, {}]}), seen)
    assert await r.hot_game("ev-a") == surge
    assert seen[0].url.path == "/internal/games/surges/live"
    assert seen[0].url.params["tenant_id"] == "ev-a"
    assert "x-lanstage-service" in seen[0].headers and "cookie" not in seen[0].headers
    r = reader(lambda request: httpx.Response(200, json={"surges": []}), seen)
    assert await r.hot_game("ev-a") is None
    r = reader(lambda request: httpx.Response(503), seen)
    assert await r.hot_game("ev-a") is None
