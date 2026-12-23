"""One client of one application: its REST side and its gateway, and the one status the
contract shows for both (contracts/bot.md, The event's connection)."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from typing import Any

from fakes import connector
from lanstage_kit.testing.discord import FakeApplication, FakeDiscord, Intents

from lanstage_bot.client import DiscordClient

API = "https://discord.test/api/v10"


def make(
    fake: FakeDiscord, app_id: str, token: str, **rest: Any
) -> tuple[DiscordClient, list[str]]:
    seen: list[str] = []
    events: list[str] = []

    async def on_dispatch(event: str, data: dict[str, Any]) -> None:
        events.append(event)

    client = DiscordClient(
        app_id,
        token,
        http=fake.http_client(),
        api_url=API,
        connector=connector(fake),
        intents=Intents.GUILDS,
        on_status=lambda c: seen.append(c.status["status"]),
        on_dispatch=on_dispatch,
        rest_options=rest,
    )
    return client, seen


async def until(check: Callable[[], bool], what: str) -> None:
    for _ in range(500):
        if check():
            return
        await asyncio.sleep(0.002)
    raise AssertionError(f"never {what}")


def app_of(fake: FakeDiscord) -> FakeApplication:
    return fake.add_application("Demo Bot")


async def test_a_client_connects_and_reports_ready() -> None:
    fake = FakeDiscord()
    app = app_of(fake)
    client, seen = make(fake, app.id, app.token)
    assert client.status["status"] == "connecting"
    await client.start()
    await until(lambda: client.status["status"] == "ready", "ready")
    assert client.status["error_code"] is None
    assert client.status["since"].endswith("Z")
    assert client.bot_user == {"id": app.bot_user_id, "name": "Demo Bot"}
    assert seen == ["ready"]
    await client.stop()
    assert fake.gateway.sessions_of(app.id) == 0


async def test_a_refused_token_fails_before_any_gateway_session() -> None:
    fake = FakeDiscord()
    client, seen = make(fake, "100000000000000009", "wrong-token")
    await client.start()
    await until(lambda: client.status["status"] == "failed", "failed")
    assert client.status["error_code"] == "token_invalid"
    assert fake.gateway.sessions == {}
    assert seen == ["failed"]
    await client.stop()


async def test_invalid_answers_on_the_rest_side_pause_the_whole_client() -> None:
    fake = FakeDiscord()
    app = app_of(fake)
    client, seen = make(fake, app.id, app.token, breaker_threshold=2)
    await client.start()
    await until(lambda: client.status["status"] == "ready", "ready")
    fake.fail_next(403, times=2)
    for _ in range(2):
        try:
            await client.rest.request("GET", "/users/@me", tenant="ev-a")
        except Exception:
            pass
    assert (client.status["status"], client.status["error_code"]) == ("paused", "invalid_requests")
    assert seen[-1] == "paused"
    await client.stop()


async def test_a_paused_or_rate_limited_client_keeps_its_gateway_ready() -> None:
    """#1507: the REST side's pause or a global 429 says nothing about the gateway, whose live
    state the minute counts read (contracts/bot.md, Counts: "While Discord is out")."""
    fake = FakeDiscord()
    app = app_of(fake)
    client, _ = make(fake, app.id, app.token, breaker_threshold=2)
    assert client.gateway_ready is False
    await client.start()
    await until(lambda: client.status["status"] == "ready", "ready")
    assert client.gateway_ready is True
    client.rest.rate_limited = True
    client._changed()
    assert client.status["status"] == "rate_limited"
    assert client.gateway_ready is True
    client.rest.rate_limited = False
    fake.fail_next(403, times=2)
    for _ in range(2):
        try:
            await client.rest.request("GET", "/users/@me", tenant="ev-a")
        except Exception:
            pass
    assert client.status["status"] == "paused"
    assert client.gateway_ready is True
    await client.stop()


async def test_a_token_dead_on_rest_stops_the_gateway_too() -> None:
    fake = FakeDiscord()
    app = app_of(fake)
    client, _ = make(fake, app.id, app.token)
    await client.start()
    await until(lambda: client.status["status"] == "ready", "ready")
    app.token = "reset-in-the-portal"
    try:
        await client.rest.request("GET", "/users/@me")
    except Exception:
        pass
    await until(lambda: fake.gateway.sessions_of(app.id) == 0, "closed its gateway session")
    assert (client.status["status"], client.status["error_code"]) == ("failed", "token_invalid")
    await client.stop()


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def paced(fake: FakeDiscord, app: FakeApplication, clock: Clock, **rest: Any) -> DiscordClient:
    """A client whose back-off and pauses pass on `clock` at once."""

    async def sleep(seconds: float) -> None:
        clock.now += seconds
        await asyncio.sleep(0)

    async def on_dispatch(event: str, data: dict[str, Any]) -> None:
        pass

    return DiscordClient(
        app.id,
        app.token,
        http=fake.http_client(),
        api_url=API,
        connector=connector(fake),
        intents=Intents.GUILDS,
        on_status=lambda c: None,
        on_dispatch=on_dispatch,
        rest_options={"clock": clock, **rest},
        sleep=sleep,
    )


async def test_a_client_paused_before_its_gateway_opens_it_once_the_pause_ends() -> None:
    fake = FakeDiscord()
    app = app_of(fake)
    clock = Clock()
    client = paced(fake, app, clock, breaker_threshold=1)
    fake.fail_next(403, path="/gateway/bot")
    await client.start()
    await until(lambda: client.status["status"] == "ready", "ready after the pause")
    assert clock.now >= 1000.0 + 600
    await client.stop()


async def test_a_global_rate_limit_on_the_gateway_url_is_waited_out_not_an_outage() -> None:
    fake = FakeDiscord()
    app = app_of(fake)
    clock = Clock()
    client = paced(fake, app, clock, max_tries=1)
    seen: list[tuple[str, str | None]] = []
    client._on_status = lambda c: seen.append((c.status["status"], c.status["error_code"]))
    fake.fail_next(429, path="/gateway/bot", global_=True, retry_after=30)
    await client.start()
    await until(lambda: client.status["status"] == "ready", "ready after the limit")
    assert ("rate_limited", None) in seen
    assert ("connecting", "discord_unavailable") not in seen
    assert clock.now >= 1000.0 + 30
    await client.stop()


async def test_a_route_rate_limit_on_the_gateway_url_backs_off_as_an_outage() -> None:
    """#1417: only Discord's global limit has a wait of Discord's own. A per-route 429 that used
    up the tries (or a full queue) took the same branch with no wait to wait out: asked again
    every second, the status never saying anything but connecting."""
    fake = FakeDiscord()
    app = app_of(fake)
    clock = Clock()
    client = paced(fake, app, clock, max_tries=1)
    seen: list[tuple[str, str | None]] = []
    client._on_status = lambda c: seen.append((c.status["status"], c.status["error_code"]))
    fake.fail_next(429, path="/gateway/bot", retry_after=0.1, times=3)
    await client.start()
    await until(lambda: client.status["status"] == "ready", "ready after the refusals")
    assert ("connecting", "discord_unavailable") in seen
    assert clock.now >= 1000.0 + 1 + 2 + 4
    await client.stop()


async def test_a_gateway_answer_without_its_url_is_asked_again() -> None:
    fake = FakeDiscord()
    app = app_of(fake)
    client = paced(fake, app, Clock())
    real = client.rest.request
    answers: list[Any] = [{"shards": 1}, ["not", "an", "object"]]

    async def request(method: str, path: str, **kw: Any) -> Any:
        found = await real(method, path, **kw)
        return answers.pop(0) if path == "/gateway/bot" and answers else found

    client.rest.request = request  # type: ignore[method-assign]
    await client.start()
    await until(lambda: client.status["status"] == "ready", "ready after the bad answers")
    await client.stop()
