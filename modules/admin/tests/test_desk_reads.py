"""What the crew desk reads and the band it shows (#744, the #1411 sweep): the agenda's items and
Food's status at once, Food's only for its crew; the Needs you band for whoever may see it, also
while nothing waits; and a "+n more" that leads where those rows are listed."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime

import httpx
from conftest import World
from fakes import FakeParts
from lanstage_kit.rights import Session
from test_parts_api import api

from lanstage_admin.home_needs import Need, needs_section
from lanstage_admin.home_routes import _minutes, desk_reads, needs_of

LATER = datetime(2030, 1, 1, tzinfo=UTC)
FOOD = Session("u5", "Noa", frozenset({"pizza.order.manage"}), LATER)
STAGE = Session("u6", "Ari", frozenset({"agenda.items.write"}), LATER)


async def test_the_desk_reads_the_agenda_and_food_at_once() -> None:
    parts = FakeParts()
    food_asked = asyncio.Event()

    async def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "pizza":
            food_asked.set()
        else:
            # One after the other, Food is asked only once the agenda answered: never here.
            await asyncio.wait_for(food_asked.wait(), 0.15)
        return parts.handler(request)

    items, food = await desk_reads(FOOD, "demo", api(parts, handler))
    assert items is not None and food is not None


async def test_the_desk_reads_food_only_for_its_crew() -> None:
    parts = FakeParts()
    items, food = await desk_reads(STAGE, "demo", api(parts))
    assert items is not None and food is None
    assert {q.url.host for q in parts.seen} == {"agenda"}


async def test_food_crew_keep_the_band_while_no_order_waits(world: World) -> None:
    assert world.alerts is not None
    assert await needs_of(world.alerts, FOOD, "demo", {"not_called_in": []}, "UTC") == []
    assert await needs_of(world.alerts, STAGE, "demo", {"not_called_in": []}, "UTC") is None
    # Food did not answer: admin does not know whether an order waits, so no band.
    assert await needs_of(world.alerts, FOOD, "demo", None, "UTC") is None


def test_more_food_rows_lead_to_food_not_health() -> None:
    order = Need("late", "Pizza order 1", "", ("Open order", "/pizza/crew/orders/o1"), (0, 1, ""))
    order = Need(**{**vars(order), "more": "/pizza/crew"})
    band = needs_section([order] * 6, health=False)
    assert '<a href="/pizza/crew">+2 more</a>' in band and "/admin/health-view" not in band


def test_odd_minutes_are_ignored() -> None:
    assert _minutes("15") == 15
    for raw in ("\u00b2", "\u0663", "-5", "x", "", None):
        assert _minutes(raw) is None
