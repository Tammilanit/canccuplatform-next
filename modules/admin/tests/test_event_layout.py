"""The Event page laid out as sheet 07 (#1522): on a PC two columns of what an organiser looks at
first, the rest below; on a phone one column. The page's order is its reading order, so the tab
order follows it and a phone stacks the sections as they are read."""

from __future__ import annotations

import re

import pytest
from conftest import World
from test_event_page import event_page

FIRST = ("basics", "language", "venue", "look", "access")
BELOW = ("web", "modules", "organisers", "storage", "privacy", "series")


def sections(html: str) -> list[str]:
    return re.findall(r'<section class="lanstage-card" id="([\w-]+)"', html)


async def test_the_basics_language_venue_look_and_access_come_first_then_the_rest(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    assert sections(await event_page(world, caplog)) == [*FIRST, *BELOW]


async def test_the_first_sections_stand_in_two_columns_the_look_and_access_on_the_right(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    page = await event_page(world, caplog)
    start = page.index('<div class="lanstage-event__columns"><div class="lanstage-event__column">')
    right = page.index('<div class="lanstage-event__column">', start + 40)
    rest = page.index('<div class="lanstage-event__rest">', right)
    assert sections(page[start:right]) == ["basics", "language", "venue"]
    assert sections(page[right:rest]) == ["look", "access"]
    assert sections(page[rest:]) == list(BELOW)


async def test_nothing_sets_its_own_tab_order(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    assert not re.search(r'tabindex="?[1-9]', await event_page(world, caplog))
