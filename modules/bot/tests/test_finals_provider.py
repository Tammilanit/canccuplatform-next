"""The mini tourney's provider API as `/finals` calls it (contracts/finals.md, The provider API):
the paths, the bearer, the app's error codes, anything else "not reachable", the name rules and
the public-address guard. Ported from the legacy bot's tests/bot/test_finals_provider.py at
12f2b03 (the table in #1722's PR)."""

from __future__ import annotations

import json

import httpx
import pytest
from finals_fake import ADDRESS, KEY, PUBLIC, FakeApp

from lanstage_bot.finals_provider import (
    NICK_MAX,
    FinalsProvider,
    public_url_or_empty,
    sanitize_nick,
    strip_foreign_urls,
)
from lanstage_bot.framework import Refused, Unreachable

SEASON = {"id": "7", "name": "Winter Cup", "state": "register", "mode": "individual"}


def provider(fake: FakeApp, public: str = ADDRESS) -> FinalsProvider:
    return FinalsProvider(fake.client(), ADDRESS, KEY, public)


def body(request: httpx.Request) -> object:
    return json.loads(request.read())


async def test_status_path_and_bearer() -> None:
    fake = FakeApp(status={**SEASON, "registered": 5, "capacity": 27})
    assert (await provider(fake).status() or {})["name"] == "Winter Cup"
    [seen] = fake.seen
    assert (seen.method, seen.url.path) == ("GET", "/api/provider/status")
    assert seen.headers["authorization"] == f"Bearer {KEY}"
    # The address guard: the checked address, the name kept for TLS and Host.
    assert (seen.url.host, seen.headers["host"]) == (PUBLIC, "finals.example.org")


async def test_status_none() -> None:
    fake = FakeApp(answer=None)
    assert await provider(fake).status() is None


async def test_register_created_and_idempotent() -> None:
    fake = FakeApp(status={**SEASON, "registered": 5, "capacity": 27})
    p = provider(fake)
    assert (await p.register("7", "123", "Player One"))["created"] is True
    assert (await p.register("7", "123", "Other"))["created"] is False
    seen = fake.seen[0]
    assert (seen.method, seen.url.path) == ("POST", "/api/provider/seasons/7/entries")
    assert body(seen) == {"discord_user_id": "123", "name": "Player One"}


async def test_cancel_204_and_entry_path() -> None:
    fake = FakeApp(status=dict(SEASON, registered=1, capacity=27))
    fake.entries["123"] = {"id": "41", "name": "Player One", "team_id": None}
    p = provider(fake)
    assert (await p.entry("7", "123"))["id"] == "41"
    await p.cancel("7", "123")
    assert "123" not in fake.entries
    assert [(s.method, s.url.path) for s in fake.seen] == [
        ("GET", "/api/provider/seasons/7/entries/by-discord/123"),
        ("DELETE", "/api/provider/seasons/7/entries/by-discord/123"),
    ]


async def test_ids_are_quoted_into_the_path() -> None:
    fake = FakeApp(status=SEASON)
    with pytest.raises(Refused):
        await provider(fake).entry("7/../x", "1")
    assert fake.seen[0].url.raw_path.decode() == (
        "/api/provider/seasons/7%2F..%2Fx/entries/by-discord/1"
    )


async def test_link_body() -> None:
    fake = FakeApp()
    link = await provider(fake).link("123", "Player One", ("111", "222"))
    assert link["url"] == fake.link
    [seen] = fake.seen
    assert (seen.method, seen.url.path) == ("POST", "/api/provider/links")
    assert body(seen) == {
        "discord_user_id": "123",
        "discord_username": "Player One",
        "role_ids": ["111", "222"],
    }


@pytest.mark.parametrize(
    ("status", "code"),
    [
        (409, "name_taken"),
        (409, "registration_closed"),
        (404, "no_season"),
        (404, "not_registered"),
        (401, "unauthorized"),
        (429, "rate_limited"),
        (400, "invalid_request"),
    ],
)
async def test_error_codes(status: int, code: str) -> None:
    fake = FakeApp(status=SEASON, refuse={"register": (status, code)})
    with pytest.raises(Refused) as info:
        await provider(fake).register("7", "1", "n")
    assert info.value.code == code


async def test_error_without_body_and_transport_error() -> None:
    fake = FakeApp(status=SEASON)
    p = provider(fake)
    fake.nonsense = True  # a 200 that is not JSON
    with pytest.raises(Unreachable):
        await p.status()
    fake.nonsense, fake.down = False, True
    with pytest.raises(Unreachable):
        await p.status()


async def test_a_server_error_or_a_code_less_refusal_is_unreachable() -> None:
    fake = FakeApp(status=SEASON, key="another")  # the app's own 401 body has no code
    with pytest.raises(Unreachable):
        await provider(fake).status()


async def test_a_private_address_is_never_called() -> None:
    fake = FakeApp(status=SEASON, addresses={"finals.example.org": ["10.0.0.5"]})
    with pytest.raises(Unreachable):
        await provider(fake).status()
    assert fake.seen == []


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Zephyr", "Zephyr"),
        ("  a   b  ", "a b"),
        ("x\u200b\ty", "x y"),
        ("[TL] Zephyr!", "TL Zephyr"),
        ("Äijä_ö-1.2", "Äijä_ö-1.2"),
        ("🔥🔥", ""),
        ("abcdefghijklmnopqrstuvwxyz", "abcdefghijklmnopqr"),
    ],
)
def test_sanitize_nick(raw: str, expected: str) -> None:
    assert sanitize_nick(raw) == expected
    assert len(sanitize_nick(raw)) <= NICK_MAX


def test_links_only_on_the_public_address() -> None:
    public = "https://finals.example.org"
    assert public_url_or_empty(f"{public}/#d=t", public) == f"{public}/#d=t"
    assert public_url_or_empty(public, public) == public
    for foreign in ("https://finals.example.org.evil.example/#d=t", "https://evil.example/"):
        assert public_url_or_empty(foreign, public) == ""
    assert public_url_or_empty(f"{public}/", "") == ""
    text = f"Cup {public}/?season=7 and https://evil.example/x www.evil.example discord://x"
    assert strip_foreign_urls(text, public) == f"Cup {public}/?season=7 and   "
