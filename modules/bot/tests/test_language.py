"""The bot in the event's language (#1607; D14 B, D15 A of docs/briefs/step-14-hardening.md):
its catalog covers every text in Finnish with the glossary's words and within Discord's limits,
and an answer only one person sees speaks their own choice, else the event's."""

from __future__ import annotations

import json
import re
from datetime import datetime
from pathlib import Path
from typing import Any

import pytest
from conftest import NOW, Env, context
from crew import CREW, PLAYER, STRANGER, World, make_world, slash
from lanstage_kit import Event

from lanstage_bot import board, food, posts, run_of_show
from lanstage_bot.commands import COMMANDS
from lanstage_bot.texts import CATALOG, LANGUAGES

FINNISH = json.loads((Path(CATALOG.name) / "fi.json").read_text(encoding="utf-8"))
REPLACED = re.compile(
    r"crew|vastuuhenkil|puhehuone|linjoilla|ajo-ohjelm|kuuma|viimeinen kutsu|kärkipel|sessio"
    r"|\btilattu",
    re.IGNORECASE,
)
"""The words docs/i18n/glossary.md replaced (the product owner, 2026-12-26), and the bot's own
old ones: a tournament session is "peli", an order called in is "soitettu"."""
LONG = "W" * 60
"""A long name or title, as the crew may type one."""


def test_every_english_text_has_its_finnish_one_with_the_same_placeholders() -> None:
    assert CATALOG.problems("fi") == []


def test_no_finnish_text_uses_a_word_the_glossary_replaced() -> None:
    # A placeholder's name and a command's own (/tournament crew) are no Finnish words.
    words = {k: re.sub(r"\{[A-Za-z0-9_]+\}|/[a-z][a-z -]*", "", v) for k, v in FINNISH.items()}
    found = {key: text for key, text in words.items() if REPLACED.search(text)}
    assert found == {}


def _sized(body: dict[str, Any]) -> None:
    """Discord's limits on a message: a few characters over and Discord refuses it."""
    assert len(body.get("content") or "") <= 2000
    for embed in body.get("embeds") or []:
        assert len(embed.get("title") or "") <= 256
        assert len(embed.get("description") or "") <= 4096
        assert len((embed.get("footer") or {}).get("text") or "") <= 2048
        assert len((embed.get("author") or {}).get("name") or "") <= 256
    for row in body.get("components") or []:
        assert all(len(b.get("label") or "") <= 80 for b in row["components"])


def _payloads(payload: dict[str, Any]) -> list[dict[str, Any]]:
    found = [payload]
    for option in payload.get("options") or []:
        found += _payloads(option)
    return found


@pytest.mark.parametrize("command", COMMANDS, ids=lambda c: c.component_key)
def test_command_names_stay_and_descriptions_fit_in_both_languages(command: Any) -> None:
    for part in _payloads(command.payload()):
        assert len(part["name"]) <= 32
        if command.menu:
            continue
        assert "name_localizations" not in part  # slash commands keep their names
        descriptions = [part["description"], *part.get("description_localizations", {}).values()]
        assert all(1 <= len(d) <= 100 for d in descriptions), part
        assert set(part.get("description_localizations", {})) == set(LANGUAGES) - {"en"}


LABELS = (
    "answer.sign_in_button",
    "doors.add",
    "doors.my_order",
    "doors.food_page",
    "doors.run_of_show",
    "doors.open_hub",
    "doors.privacy_page",
    "announce.send",
    "announce.back",
    "announce.composer",
    "announce.info",
    "announce.important",
    "announce.urgent",
    "ticker.stop_now",
    "ticker.keep",
    "tournament.yes_leave",
    "tournament.yes_cant",
    "tournament.no",
    "tournament.my_sessions",
    "tournament.standings",
    "tournament.crew_page",
    "photos.remove",
    "food.add",
    "food.my_order",
    "footage.share",
    "dm.open",
)
FORMS = ("announce.title", "announce.body", "ticker.keep_form", "ticker.keep_field")


@pytest.mark.parametrize("lang", LANGUAGES)
def test_buttons_and_forms_fit_discords_limits(lang: str) -> None:
    say = CATALOG.words(lang)
    assert all(len(say(k)) <= 80 for k in LABELS)
    assert all(len(say(k)) <= 45 for k in FORMS)  # a form's title and its fields' labels


def _ctx() -> Any:
    return {**context("ev-a"), "primary_hostname": "a.example.test", "time_zone": "Europe/Helsinki"}


def test_the_longest_finnish_posts_fit_discords_limits() -> None:
    ctx, at = _ctx(), datetime(2026, 11, 25, 10, 0, tzinfo=NOW.tzinfo)
    rows = [
        {"title": LONG, "location": LONG, "starts_at": NOW.isoformat(), "kind": "quiet_hours",
         "ends_at": NOW.isoformat()}
        for _ in range(5)
    ]  # fmt: skip
    orders = [
        {"seq": n, "state": s, "closes_at": NOW.isoformat()}
        for n, s in enumerate(("open", "closed", "placed", "arrived") * 3)
    ]
    agenda = {"current": rows, "next": rows}
    _sized(board.message(ctx, agenda, orders, LONG, None, at, "fi"))
    for state in ("open", "closed", "placed", "arrived", "done", "cancelled"):
        order = {
            "seq": 12, "pizzeria": LONG, "state": state, "closes_at": NOW.isoformat(),
            "estimate_at": NOW.isoformat(), "pickup": LONG, "pizza_count": 1234, "holder": LONG,
            "revision": 1, "last_call": state == "open",
        }  # fmt: skip
        _sized(food.message(ctx, order, "po_1", None, lambda p: "https://a.example.test" + p, "fi"))
    item = {"title": LONG, "location": LONG, "starts_at": NOW.isoformat()}
    for kind, data in (
        ("agenda.reminder.triggered", {"item": item, "lead_minutes": 1439}),
        ("agenda.item.announced", {"item": item, "message": LONG * 30}),
    ):
        event = Event("e1", kind, 1, NOW.isoformat(), "agenda", data, tenant="ev-a")
        _sized(run_of_show.post(ctx, event, None, "fi"))
    _sized(posts.body(ctx, LONG, LONG * 60, CATALOG.words("fi")("post.from_crew"), None, None))


@pytest.fixture
def world(env: Env) -> World:
    w = make_world(env)
    w.outside.on("agenda", "GET", "/api/agenda/now", None, {"current": [NOW_ITEM], "next": []})
    return w


NOW_ITEM = {"title": "Doors open", "starts_at": NOW.isoformat(), "location": "Hall"}


async def test_an_answer_speaks_the_events_language_when_nobody_chose(world: World) -> None:
    world.env.deps.event_settings.values["language"] = "fi"
    await world.run(slash("now", locale="en-US"))  # Discord's own language does not decide
    assert world.text == "Nyt: Demo Event\nNyt · Doors open · Hall"


async def test_a_persons_own_choice_comes_before_the_events(world: World) -> None:
    world.outside.languages[PLAYER] = "fi"
    await world.run(slash("now"))
    assert world.text == "Nyt: Demo Event\nNyt · Doors open · Hall"
    world.env.deps.event_settings.values["language"] = "fi"
    world.outside.languages[CREW] = "en"
    await world.run(slash("now", user=CREW))
    assert world.text == "Now at Demo Event\nNow · Doors open · Hall"


async def test_someone_without_an_account_reads_the_events_language(world: World) -> None:
    world.env.deps.event_settings.values["language"] = "fi"
    await world.run(slash("now", user=STRANGER))
    assert world.text.startswith("Kirjaudu kerran tapahtumaan Demo Event")


async def test_the_crews_platform_command_stays_english(world: World) -> None:
    world.env.deps.event_settings.values["language"] = "fi"
    world.outside.languages[CREW] = "fi"
    answer = {"incidents": [], "in_window": True}
    world.outside.on("admin", "GET", "/api/admin/incidents", None, answer)
    await world.run(slash("platform", "status", user=CREW))
    assert world.text == "Demo Event: all clear\nAlerts are sent now."
