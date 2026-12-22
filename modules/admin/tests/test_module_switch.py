"""The Modules card and its switches (#745; the admin control room brief, sheet 04, U4 A, E1 A):
every part but the run of show, admin, sign-in and the look has a switch; switching one off asks
first, says what happens and names its live work; switching on needs no confirm."""

from __future__ import annotations

import json
import re
from typing import Any

import httpx
import pytest
from conftest import World, owner_and_member

ORIGIN = {"origin": "https://admin.example.test"}
EVERY_ON = {
    "screen.enabled": "1",
    "pizza.enabled": "1",
    "tournament.enabled": "1",
    "moments.enabled": "1",
    "notify.enabled": "1",
    "games.enabled": "1",
    "bot.enabled": "1",
}


async def owner(world: World, caplog: pytest.LogCaptureFixture) -> httpx.AsyncClient:
    session, _ = await owner_and_member(world, caplog)
    return world.browser(session)


def puts(world: World) -> list[Any]:
    return [json.loads(r.content) for r in world.tenants.seen if r.method == "PUT"]


def modules(page: str) -> str:
    found = re.search(r'<section[^>]*id="modules".*?</section>', page, re.S)
    assert found
    return found.group(0)


def row(card: str, name: str) -> str:
    found = re.search(rf"<tr>(?:(?!</tr>).)*?<strong>{name}</strong>.*?</tr>", card, re.S)
    assert found, name
    return found.group(0)


async def test_every_part_but_the_four_has_a_switch_in_sheet_04_s_order(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    card = modules((await (await owner(world, caplog)).get("/admin/event")).text)
    names = re.findall(r"<strong>([^<]+)</strong>", card)
    assert names == [
        "Run of show",
        "Admin",
        "Sign-in",
        "Look",
        "Screens",
        "Food",
        "Tournament",
        "Moments",
        "Notifications",
        "Games",
        "Discord bot",
    ]
    for name in ("Run of show", "Admin", "Sign-in", "Look"):
        assert "Always on" in row(card, name) and "role=switch" not in row(card, name)
    for key in EVERY_ON:  # a flag never saved is on: its box is ticked
        assert re.search(rf'name="{re.escape(key)}" value="1" checked>', card), key
    assert 'href="/pizza/crew/settings"' in row(card, "Food")


async def test_each_part_says_how_it_is_doing_now(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    world.tenants.flags["games.enabled"] = False
    card = modules((await (await owner(world, caplog)).get("/admin/event")).text)
    assert "7 of 8 screens online" in row(card, "Screens")
    assert "2 orders open · closes 12:30" in row(card, "Food")
    assert "1 session running" in row(card, "Tournament")
    assert "1 on the screens" in row(card, "Moments")
    assert "212 people subscribed" in row(card, "Notifications")
    games = row(card, "Games")
    assert "Off · not used at this event" in games and "checked" not in games


async def test_a_part_that_does_not_answer_says_so(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    world.parts.down.add("pizza")
    card = modules((await (await owner(world, caplog)).get("/admin/event")).text)
    assert "No answer" in row(card, "Food")


async def test_switching_off_asks_first_says_what_happens_and_names_live_work(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    typed = {k: v for k, v in EVERY_ON.items() if k != "pizza.enabled"}
    r = await browser.post(
        "/admin/event/modules", data=typed | {"flags_version": "4"}, headers=ORIGIN
    )
    assert r.status_code == 200 and puts(world) == []
    card = modules(r.text)
    assert "Switch Food off?" in card
    assert "its pages say it is not at this event" in card
    assert "2 orders are open. They stay as they are, hidden." in card
    assert "Nothing is deleted." in card
    # The confirm sends what was typed again, with its version and the confirm itself.
    assert 'name="confirm" value="1"' in card and 'name="flags_version" value="4"' in card
    assert 'name="screen.enabled" value="1"' in card and 'name="pizza.enabled"' not in card
    assert ">Switch Food off</button>" in card and ">Keep it on</a>" in card
    r = await browser.post(
        "/admin/event/modules",
        data=typed | {"flags_version": "4", "confirm": "1"},
        headers=ORIGIN,
    )
    assert r.status_code == 303 and r.headers["location"] == "/admin/event?saved=modules#modules"
    assert puts(world) == [{"flags_version": 4, "flags": {"pizza.enabled": False}}]


@pytest.mark.parametrize(
    ("key", "name", "live"),
    [
        ("tournament.enabled", "Tournament", "1 session is running."),
        ("moments.enabled", "Moments", "1 moment is on the screens."),
        ("screen.enabled", "Screens", "7 screens are online."),
    ],
)
async def test_the_dialog_names_each_part_s_live_work(
    world: World, caplog: pytest.LogCaptureFixture, key: str, name: str, live: str
) -> None:
    typed = {k: v for k, v in EVERY_ON.items() if k != key} | {"flags_version": "4"}
    r = await (await owner(world, caplog)).post("/admin/event/modules", data=typed, headers=ORIGIN)
    card = modules(r.text)
    assert f"Switch {name} off?" in card and live in card


async def test_moments_off_says_emergencies_still_reach_the_screens(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    typed = {k: v for k, v in EVERY_ON.items() if k != "moments.enabled"} | {"flags_version": "4"}
    r = await (await owner(world, caplog)).post("/admin/event/modules", data=typed, headers=ORIGIN)
    assert "An emergency still reaches the screens" in modules(r.text)


async def test_live_work_that_could_not_be_read_is_said(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    world.parts.down.add("pizza")
    typed = {k: v for k, v in EVERY_ON.items() if k != "pizza.enabled"} | {"flags_version": "4"}
    r = await (await owner(world, caplog)).post("/admin/event/modules", data=typed, headers=ORIGIN)
    assert "What runs in Food could not be read." in modules(r.text)


async def test_switching_on_needs_no_confirm(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    world.tenants.flags["games.enabled"] = False
    data = EVERY_ON | {"flags_version": "4"}
    r = await (await owner(world, caplog)).post("/admin/event/modules", data=data, headers=ORIGIN)
    assert r.status_code == 303
    assert puts(world) == [{"flags_version": 4, "flags": {"games.enabled": True}}]
