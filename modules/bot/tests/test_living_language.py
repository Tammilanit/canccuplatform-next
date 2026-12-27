"""The living messages in the event's language (#1607; D15 A of the step 14 brief): the board and
each food order's message speak admin's `language`, and are drawn again when it changes."""

from __future__ import annotations

from typing import Any

import pytest
from conftest import Env
from lanstage_kit import Event
from living_world import World, item, raw, text, world

from lanstage_bot import food


@pytest.fixture
async def w(env: Env) -> World:
    return await world(env)


async def test_in_a_finnish_event_the_board_speaks_finnish(w: World) -> None:
    # #1607: the board is everyone's, so it speaks the event's language (admin's `language`).
    w.d.event_settings.values["language"] = "fi"
    quiet = item("Quiet hours", "2026-11-27T09:00:00Z", "", kind="quiet_hours")
    w.agenda.current = [{**quiet, "ends_at": "2026-11-27T11:00:00Z"}]
    w.agenda.next = [item("Match 2", "2026-11-27T10:30:00Z", "on the stage")]
    await w.order_event("opened")
    await w.editor.tick()
    assert text(w.board()[0]) == (
        "Demo Event · perjantai\n"
        "Nyt · Quiet hours klo 13.00 asti\n"
        "Seuraavaksi · 12.30 · Match 2 · on the stage\n"
        "Ruoka · tilaus 2 auki klo 12.30 asti\n"
        "Päivitetty klo 12.00 · ohjelma ajan tasalla"
    )


async def test_an_empty_board_in_both_languages(w: World) -> None:
    await w.editor.tick()
    assert text(w.board()[0]).splitlines()[1:4] == [
        "Now · nothing on the run of show",
        "Next · nothing planned",
        "Food · nothing open",
    ]
    w.d.event_settings.values["language"] = "fi"
    await food.on_language(w.d, language_changed())
    w.clock.move(60)
    await w.editor.tick()
    assert text(w.board()[0]).splitlines()[1:4] == [
        "Nyt · ohjelmassa ei ole mitään",
        "Seuraavaksi · ei mitään tulossa",
        "Ruoka · ei avoimia tilauksia",
    ]


async def test_a_food_order_in_finnish_through_its_steps(w: World) -> None:
    w.d.event_settings.values["language"] = "fi"
    await w.order_event("opened")
    await w.editor.tick()
    [message] = w.food()
    assert text(message) == (
        "Tilaus 2 · Demo Trattoria\n"
        "Auki klo 12.30 asti · 3 pizzaa · hoitaja Player Two\n"
        "● auki  ○ suljettu  ○ soitettu  ○ perillä"
    )
    assert message["components"][0]["components"][0]["label"] == "Lisää pizza"
    steps: list[tuple[str, dict[str, Any], str]] = [
        ("closing", {"revision": 2}, "Viimeinen tilaisuus: sulkeutuu klo 12.30"),
        ("closed", {"state": "closed", "revision": 3}, "Suljettu · 3 pizzaa"),
        (
            "placed",
            {"state": "placed", "revision": 4, "estimate_at": "2026-11-27T10:50:00Z"},
            "Soitettu · noin klo 12.50 · 3 pizzaa",
        ),
        (
            "arrived",
            {"state": "arrived", "revision": 5, "pickup": "Aula"},
            "Pizza on täällä · nouda: Aula",
        ),
        ("done", {"state": "done", "revision": 6}, "Valmis · 3 pizzaa jaettu"),
    ]
    for kind, changes, line in steps:
        await w.order_event(kind, **changes)
        w.clock.move(60)
        await w.editor.tick()
        assert text(w.food()[0]).splitlines()[1].startswith(line), kind
    assert "Oma tilaus" not in raw(w.food()[0])  # a finished order has no button


async def test_the_living_messages_follow_a_change_of_the_events_language(w: World) -> None:
    await w.order_event("opened")
    await w.editor.tick()
    assert text(w.food()[0]).splitlines()[1].startswith("Open until 12:30")
    w.d.event_settings.values["language"] = "fi"
    await food.on_language(w.d, language_changed(keys=["timezone"]))  # not the language
    w.clock.move(60)
    await w.editor.tick()
    assert text(w.food()[0]).splitlines()[1].startswith("Open until 12:30")
    await food.on_language(w.d, language_changed())
    await w.editor.tick()
    assert text(w.food()[0]).splitlines()[1].startswith("Auki klo 12.30 asti")
    assert text(w.board()[0]).startswith("Demo Event · perjantai")


def language_changed(keys: list[str] | None = None) -> Event:
    data = {"module": "admin", "keys": keys or ["language"], "settings_version": 2}
    return Event("s1", "admin.settings.changed", 1, "x", "admin", data, tenant="ev-a")
