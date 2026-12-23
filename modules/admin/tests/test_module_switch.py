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
    found = re.search(rf"<tr[^>]*>(?:(?!</tr>).)*?<strong>{name}</strong>.*?</tr>", card, re.S)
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
    # Sheet 04 C: keeping it on is the primary way, switching off the quiet danger one.
    assert re.search(r'lanstage-button--danger-ghost" type="submit">Switch Food off</button>', card)
    assert re.search(r'lanstage-button--primary" href="[^"]*">Keep it on</a>', card)
    # What happens, as real bullets; the live work in the kit's warning notice, not a bold line.
    assert '<ul class="lanstage-checks"><li>Food leaves the menu and the hub' in card
    warn = re.search(
        r'<div class="lanstage-notice lanstage-notice--warn".*?</div></div>', card, re.S
    )
    assert warn and "2 orders are open. They stay as they are, hidden." in warn.group(0)
    assert "<strong>2 orders" not in card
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


def dot(line: str) -> str:
    found = re.search(r'<span class="lanstage-dot lanstage-dot--(\w+)" aria-hidden="true">', line)
    assert found, line
    return found.group(1)


async def test_each_now_line_starts_with_its_tile_s_dot(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    """Sheet 04 A, B: the same tones as the control center's tiles, from the same read."""
    world.tenants.flags["notify.enabled"] = False
    world.parts.down.add("pizza")
    card = modules((await (await owner(world, caplog)).get("/admin/event")).text)
    tones = {
        "Screens": "down",  # 7 of 8 online, as its tile
        "Food": "down",  # no answer
        "Tournament": "ok",
        "Moments": "info",
        "Notifications": "plain",  # off
        "Games": "ok",
        "Discord bot": "ok",
    }
    for name, tone in tones.items():
        assert dot(row(card, name)) == tone, name
        # On a phone the Now line under the name starts with the same dot.
        phone = re.search(r'lanstage-only-phone">(.*?)</span></td>', row(card, name), re.S)
        assert phone and dot(phone.group(1)) == tone, name


async def test_games_and_the_bot_say_how_they_are_doing(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    card = modules((await browser.get("/admin/event")).text)
    assert "14 games being played" in row(card, "Games")
    assert "Connected to the event&#x27;s server" in row(card, "Discord bot")
    world.parts.status["bot"] = {"client": "ready", "guild_bound": False}
    world.parts.status["games"] = {"playing": 0, "counted_at": None}
    card = modules((await browser.get("/admin/event")).text)
    assert "Not on a server yet" in row(card, "Discord bot")
    assert dot(row(card, "Discord bot")) == "plain"
    assert "No game being played" in row(card, "Games")
    world.parts.status["bot"] = {"client": "failed", "guild_bound": True}
    world.parts.down.add("games")
    card = modules((await browser.get("/admin/event")).text)
    assert "Not connected" in row(card, "Discord bot")
    assert dot(row(card, "Discord bot")) == "down"
    assert "No answer" in row(card, "Games")


async def test_an_off_part_s_row_is_dimmed(world: World, caplog: pytest.LogCaptureFixture) -> None:
    world.tenants.flags["games.enabled"] = False
    card = modules((await (await owner(world, caplog)).get("/admin/event")).text)
    assert row(card, "Games").startswith('<tr class="lanstage-modules__off">')
    assert row(card, "Food").startswith("<tr>")


async def test_always_on_is_one_muted_line(world: World, caplog: pytest.LogCaptureFixture) -> None:
    card = modules((await (await owner(world, caplog)).get("/admin/event")).text)
    assert '<span class="lanstage-modules__always">Always on</span>' in row(card, "Run of show")


async def test_tournament_and_moments_link_their_organiser_settings(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    card = modules((await (await owner(world, caplog)).get("/admin/event")).text)
    assert 'href="/tournament/crew/settings"' in row(card, "Tournament")
    assert 'href="/moments/priorities"' in row(card, "Moments")


@pytest.mark.parametrize(
    ("module", "field", "words"),
    [
        ("pizza", "open_orders", "1 order is open. It stays as it is, hidden."),
        ("tournament", "sessions_running", "1 session is running. It stays as it is, hidden."),
        ("moments", "on_air", "1 moment is on the screens. It waits, off the screens."),
        ("screen", "online", "1 screen is online. It stays paired."),
    ],
)
def test_one_live_thing_is_named_in_the_singular(module: str, field: str, words: str) -> None:
    from lanstage_admin.module_confirm import live_words
    from lanstage_admin.parts_api import Reads

    assert live_words(module, Reads(items=None, status={module: {field: 1}})) == words
    many = live_words(module, Reads(items=None, status={module: {field: 2}}))
    assert many is not None and many.startswith("2 ") and " They " in many
