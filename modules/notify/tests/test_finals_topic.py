"""The `finals` topic as the bot registers it (contracts/notify.md; U9 A of the Finals brief):
Notify takes the registration, off for everybody until they pick it, and turns the bot's
"sign-up is open" and champions news into one event-wide notification each, in English and
Finnish, with no link."""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

from topics import CONTRACT

from lanstage_notify import engine, registry

NOW = datetime(2026, 12, 29, 18, 0, tzinfo=UTC)
SEASON = {"id": "4", "name": "Frost Open", "format": "eight", "mode": "individual"}


def finals() -> dict[str, Any]:
    text = CONTRACT.read_text()
    block = re.search(r"The `finals` registration in full.*?```json\n(.*?)```", text, re.S)
    assert block is not None
    value: dict[str, Any] = json.loads(block.group(1))
    return value


def made(type_: str, data: dict[str, Any]) -> list[engine.Candidate]:
    reg = registry.validate("finals", finals())
    envelope = {"id": "e1", "type": type_, "tenant": "demo", "data": data}
    out: list[engine.Candidate] = []
    for t in reg["triggers"]:
        zone = ZoneInfo("Europe/Helsinki")
        out += engine.evaluate("finals", t, ["push", "discord_dm"], {}, envelope, NOW, zone)
    return out


def test_notify_takes_it_off_until_a_person_picks_it() -> None:
    reg = registry.validate("finals", finals())
    assert reg["owner"] == "bot" and set(reg["parts"]) == {"event"}
    assert reg["parts"]["event"]["defaults"] == {"push": False, "discord_dm": False}


def test_sign_up_open_and_the_champions_each_make_one_notification() -> None:
    [opened] = made("bot.finals.signup_opened", {"season": SEASON, "capacity": 24, "signed_up": 3})
    assert (opened.part, opened.audience, opened.url) == ("event", "public", None)
    assert (opened.title, opened.body) == (
        "Finals sign-up is open: Frost Open",
        "Sign up with /finals in Discord. No team needed: we draw them.",
    )
    assert opened.translations["fi"]["title"] == "Finals-ilmoittautuminen auki: Frost Open"
    team = {"id": "7", "name": "Team 7", "players": ["P7a", "P7b", "P7c"]}
    [champions] = made("bot.finals.champions", {"season": SEASON, "champions": team, "places": []})
    assert (champions.title, champions.body) == (
        "Frost Open: the champions",
        "Team 7 won the Finals mini tourney.",
    )
    assert champions.translations["fi"]["body"] == "Team 7 voitti Finals-miniturnauksen."
    assert made("bot.finals.teams_drawn", {"season": SEASON, "teams": []}) == []


def test_the_bell_names_the_finals_switch_in_both_languages() -> None:
    from lanstage_notify import language, news_views

    assert "finals" in news_views.WORDS and news_views.ICONS["finals"] == "flag"
    for lang in ("en", "fi"):
        words = language.TEXTS.words(lang)
        assert words("news.topic.finals") == "Finals"
        assert "Finals" in words("news.topic.finals_text")
