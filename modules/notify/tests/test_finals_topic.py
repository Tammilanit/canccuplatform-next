"""The `finals` topic as the bot registers it (contracts/notify.md; U9 A of the Finals brief):
Notify takes the registration, off for everybody until they pick it, and turns the bot's
"sign-up is open" and champions news into one event-wide notification each, in English and
Finnish, with no link."""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime, timedelta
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
    assert reg["owner"] == "bot" and set(reg["parts"]) == {"event", "personal"}
    assert reg["parts"]["event"]["defaults"] == {"push": False, "discord_dm": False}
    # Additive (#1733): the match message, on for the person it names.
    assert reg["parts"]["personal"]["defaults"] == {"push": True, "discord_dm": False}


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


def test_a_ready_match_makes_one_personal_notification_for_its_player() -> None:
    """#1733: the player's team, its players and whom it plays; a series has no match number."""
    data = {
        "user_id": "u_7a",
        "season": SEASON,
        "round": {"round": 2, "name": "Round 2", "format": "quickcash"},
        "match": {"id": "4", "number": 2},
        "team": {"id": "7", "name": "Team 7"},
        "players": "P7a, P7b, P7c",
        "against": "Team 4, Team 8",
        "room": None,
    }
    [ready] = made("bot.finals.match_ready", data)
    assert (ready.part, ready.audience, ready.urgent, ready.url) == (
        "personal",
        "personal",
        False,
        None,
    )
    assert ready.user_ids == ("u_7a",)
    assert (ready.title, ready.body) == (
        "Your match is ready: Round 2, match 2",
        "You are in Team 7: P7a, P7b, P7c. Against Team 4, Team 8."
        " The lobby code: /finals in Discord.",
    )
    assert ready.translations["fi"]["title"] == "Ottelusi on valmis: Round 2, ottelu 2"
    assert ready.expires_at == NOW + timedelta(minutes=60)
    [series] = made("bot.finals.match_ready", {**data, "match": {"id": "9", "number": None}})
    assert series.title == "Your match is ready: Round 2"


def test_a_ready_match_names_the_teams_voice_room_when_there_is_one() -> None:
    """#1731: the bot made the team a voice room; the message names it with a link, once."""
    link = "https://discord.com/channels/100000000000000501/100000000000000777"
    data = {
        "user_id": "u_7a",
        "season": SEASON,
        "round": {"round": 2, "name": "Round 2", "format": "quickcash"},
        "match": {"id": "4", "number": None},
        "team": {"id": "7", "name": "Team 7"},
        "players": "P7a, P7b, P7c",
        "against": "Team 4, Team 8",
        "room": {"name": "Finals · Team 7", "link": link},
    }
    [ready] = made("bot.finals.match_ready", data)
    assert ready.title == "Your match is ready: Round 2"
    assert ready.body.endswith(f"/finals in Discord. Your voice room: Finals · Team 7 {link}")
    assert ready.translations["fi"]["body"].endswith(f"Puhekanavasi: Finals · Team 7 {link}")
