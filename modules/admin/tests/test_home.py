"""The control center's cards under its tiles (#744, sheet 02): Modules, how many parts are on and
which are off, and Event basics, each with its link to the Event page. The pages themselves are in
the menu, which the control center and the crew desk lead (the PO's look round, 2026-12-21)."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest
from conftest import World, owner_and_member
from lanstage_kit.page_check import page_problems

from lanstage_admin.home_page import basics_card, modules_card


async def test_home_shows_the_modules_and_the_event_basics(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    r = await world.browser(owner).get("/admin/")
    assert r.status_code == 200
    modules = r.text.split('id="home-modules"')[1].split("</section>")[0]
    assert "Manage modules →" in modules and 'href="/admin/event#modules"' in modules
    basics = r.text.split('id="home-basics"')[1].split("</section>")[0]
    assert "Demo Event" not in basics  # the header names the event
    assert "Fri 4 \u2013 Sun 6 Dec" in basics and "Europe / Helsinki" in basics
    assert 'href="/admin/event">Edit basics →' in basics
    assert page_problems(r.text) == []


async def test_the_home_lists_no_pages_the_menu_holds(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    r = await world.browser(owner).get("/admin/")
    main = r.text.split("<main")[1]
    for gone in ("Your pages", "Open the live view", "Pair a screen", "lanstage-pagehead__desc"):
        assert gone not in main
    # The menu leads with the control center, then the crew desk, without a heading.
    menu = r.text.split('id="lanstage-menu"')[1]
    first = menu.split('<p class="lanstage-overline')[0]
    assert 'href="/admin/" aria-current="page"' in first and ">Control center<" in first
    assert 'href="/admin/desk"' in first and ">Crew desk<" in first


def test_modules_count_the_parts_on_and_name_those_off() -> None:
    on = modules_card({"flags_version": 1, "flags": {}})
    assert "11 on · 0 off" in on
    off = modules_card({"flags": {"pizza.enabled": False, "moments.enabled": False}})
    assert "9 on · 2 off (Food, Moments)" in off
    assert "didn&#x27;t answer" in modules_card(None)


def test_event_basics_say_the_dates_zone_and_venue() -> None:
    event = {
        "name": "Demo Event",
        "time_zone": "UTC",
        "starts_at": datetime(2030, 3, 1, 10, tzinfo=UTC).isoformat(),
        "ends_at": datetime(2030, 3, 3, 16, tzinfo=UTC).isoformat(),
        "venue": {"name": "Demo Hall"},
    }
    assert "Fri 1 \u2013 Sun 3 Mar · UTC · Demo Hall" in basics_card(event)
    assert "No dates yet" in basics_card({"name": "Demo Event", "time_zone": "UTC"})
