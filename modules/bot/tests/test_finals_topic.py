"""Notify's `finals` topic (contracts/notify.md, Topics and sources; U9 A of the Finals brief):
registered by the bot at start, "sign-up is open" and the champions for whoever picks it, off
until then; the registration is the contract's JSON block."""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import httpx
from lanstage_kit import ServiceIdentity

from lanstage_bot.finals_topic import FINALS, register

CONTRACT = Path(__file__).resolve().parents[3] / "contracts" / "notify.md"


def contract_block() -> Any:
    text = CONTRACT.read_text()
    found = re.search(r"The `finals` registration in full[^\n]*\n\n```json\n(.*?)```", text, re.S)
    assert found is not None
    return json.loads(found.group(1))


def test_the_registration_is_the_contracts_block() -> None:
    """Notify's own check of the block is Notify's test (modules/notify/tests)."""
    assert FINALS == contract_block()
    assert FINALS["owner"] == "bot"
    assert FINALS["parts"]["event"]["defaults"] == {"push": False, "discord_dm": False}
    # The match message (#1733) is on for everybody it names: they signed up themselves.
    assert FINALS["parts"]["personal"]["defaults"] == {"push": True, "discord_dm": False}
    events = [t["event"] for t in FINALS["triggers"]]
    # A match with a number or a series, each with the team's voice room or without (#1731).
    ready = ["bot.finals.match_ready"] * 4
    assert events == ["bot.finals.signup_opened", "bot.finals.champions", *ready]
    for t in FINALS["triggers"]:
        assert "url" not in t and set(t["fi"]) == {"title", "body"}
        assert "urgent" not in t  # held through quiet hours by the bot itself


async def test_it_is_registered_until_notify_answers() -> None:
    answers = iter([503, 200])
    seen: list[httpx.Request] = []

    def handle(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(next(answers))

    async def no_wait(_: float) -> None:
        return None

    http = httpx.AsyncClient(transport=httpx.MockTransport(handle))
    await register(http, "http://notify:8080/", ServiceIdentity("bot", b"k" * 32), sleep=no_wait)
    assert [r.url.path for r in seen] == ["/internal/notify/topic-types/finals"] * 2
    assert json.loads(seen[-1].content) == FINALS
