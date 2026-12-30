"""The demo's Finals feed (events/demo/finals-feed.json, O7): five stages of one made-up season,
turned by the clock, answering for https://finals.demo.test only, with its own key."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest

from lanstage_bot.finals_app import FinalsApp, FinalsError
from lanstage_bot.finals_feed import ADDRESS, Feed
from lanstage_bot.finals_view import view

FEED = Path(__file__).resolve().parents[3] / "events" / "demo" / "finals-feed.json"
START = datetime(2026, 12, 30, 14, 0, tzinfo=UTC)  # a multiple of 30 minutes: stage one


def feed_at(when: datetime) -> Feed:
    return Feed.load(str(FEED), lambda: when)


def test_the_stages_go_from_sign_up_to_champions() -> None:
    data = json.loads(FEED.read_text())
    assert [s["name"] for s in data["stages"]] == [
        "signup",
        "drawn",
        "playing",
        "final",
        "champions",
    ]
    states = [view(s["season"])["season"]["state"] for s in data["stages"]]
    assert states == ["register", "active", "active", "active", "finished"]
    assert 'lobbyId": "' not in FEED.read_text()  # no lobby code, even made up
    minutes = data["stage_minutes"]
    names = [feed_at(START + timedelta(minutes=minutes * i)).stage()["name"] for i in range(6)]
    assert names == ["signup", "drawn", "playing", "final", "champions", "signup"]


async def test_it_answers_for_its_address_with_its_key() -> None:
    def no_network(request: httpx.Request) -> httpx.Response:
        raise AssertionError(f"the feed went to the network: {request.url}")

    app = FinalsApp(httpx.AsyncClient(transport=httpx.MockTransport(no_network)))
    app.feed = feed_at(START + timedelta(minutes=13))
    answer = await app.test(ADDRESS, "demo-finals-key")
    assert answer is not None and view(answer)["live_round"] == 2
    with pytest.raises(FinalsError) as refused:
        await app.test(ADDRESS, "another-key")
    assert refused.value.code == "unauthorized"
    assert not app.feed.serves("https://finals.example.org")
