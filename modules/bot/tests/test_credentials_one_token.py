"""The one-token rule on the Discord page (contracts/bot.md, The client pool; ADR 0033): a new own
application's token is refused while another bot still holds a gateway session on it, so the
platform and an old bot never run on one token at once. The check reads the bot user's presence
in a server it is in, from an invisible session of its own (token_probe.py)."""

from __future__ import annotations

from typing import Any

import httpx
import pytest
from conftest import Env
from lanstage_kit.testing.discord import FakeApplication, Intents
from test_credentials import code, own_body, put

from lanstage_bot.lease import lease_key, lease_value


def in_a_server(env: Env, **options: Any) -> FakeApplication:
    app = env.discord.add_application("Old Bot", **options)
    env.discord.add_guild("Demo Community", bots=[app.id])
    return app


async def other_bot(env: Env, app: FakeApplication) -> Any:
    """Another bot's own gateway session on the token, online as a running bot's is."""
    ws = await env.discord.gateway.connect(env.discord.gateway_url)
    await ws.recv()
    await ws.send({"op": 2, "d": {"token": app.token, "intents": Intents.GUILDS, "properties": {}}})
    assert (await ws.recv())["t"] == "READY"
    return ws


async def platforms_client(env: Env, app_id: str, token: str) -> None:
    """The lease the pool holds while the platform's own client runs on `token` (pool.py)."""
    value = lease_value("another-container", token)
    assert await env.deps.keys.acquire(lease_key(app_id), value, 30_000)


async def stored(env: Env) -> list[Any]:
    return await env.fetch("ev-a", "SELECT application_id, bot_token FROM bot_connections")


async def test_a_token_another_bot_still_runs_on_is_refused_until_it_stops(env: Env) -> None:
    app = in_a_server(env)
    running = await other_bot(env, app)
    r = await put(env, own_body(app))
    assert code(r) == (409, "token_in_use")
    assert "stop" in r.json()["error"]["message"]
    assert await stored(env) == []
    assert env.events("ev-a") == [] and env.audit.entries == []
    await running.close(1000)
    r = await put(env, own_body(app))
    assert r.status_code == 200
    assert [row["application_id"] for row in await stored(env)] == [app.id]


async def test_the_events_own_session_on_its_application_is_not_another_bot(env: Env) -> None:
    """Rotating a credential of the application the event already holds: the session on the token
    is the platform's own client, so the check is not made."""
    app = in_a_server(env)
    assert (await put(env, own_body(app))).status_code == 200
    platform = await other_bot(env, app)
    await platforms_client(env, app.id, app.token)
    r = await put(env, own_body(app, revision=1, client_secret=None, bot_token=app.token))
    assert r.status_code == 200
    await platform.close(1000)


async def test_without_the_presence_intent_the_check_cannot_run_and_the_token_is_taken(
    env: Env,
) -> None:
    """The platform runs an own application without its privileged intents, those features off
    (contracts/bot.md, Missing intents), so a token is not refused for that."""
    app = in_a_server(env, privileged=Intents.GUILD_MEMBERS)
    r = await put(env, own_body(app))
    assert r.status_code == 200


async def test_a_gateway_that_cannot_be_reached_stores_nothing(env: Env) -> None:
    app = in_a_server(env)

    async def unreachable(url: str) -> Any:
        raise OSError("connection refused")

    env.deps.gateway = unreachable
    assert code(await put(env, own_body(app))) == (503, "discord_unavailable")
    assert await stored(env) == []


async def test_the_page_says_to_stop_the_other_bot_first(env: Env) -> None:
    async with env.client() as c:
        r = await c.get("/?error=token_in_use", headers=env.admin())
    assert "Another bot still runs on that token" in r.text


async def test_reentered_right_after_clearing_the_platforms_closing_client_is_not_another_bot(
    env: Env,
) -> None:
    """#1258: after going back to shared, the platform's own client on the application closes
    within a pool tick (its lease held until then). Its session is not another bot's, so the
    application entered again at once is not refused with token_in_use."""
    app = in_a_server(env)
    closing = await other_bot(env, app)
    await platforms_client(env, app.id, app.token)
    r = await put(env, own_body(app))
    assert r.status_code == 200, r.text
    await closing.close(1000)


async def test_a_new_token_for_a_leased_application_is_probed(env: Env) -> None:
    """#1284: the platform's client still runs on the application's old token (its lease held)
    while a new token is entered, one another bot already runs on: refused, the lease
    notwithstanding."""
    app = in_a_server(env)
    running = await other_bot(env, app)
    await platforms_client(env, app.id, "the-token-before-the-reset")
    assert code(await put(env, own_body(app))) == (409, "token_in_use")
    assert await stored(env) == []
    await running.close(1000)


async def test_a_rotated_token_of_the_events_own_application_is_probed(env: Env) -> None:
    """#1284: rotating the token of the application the event holds: the platform's client runs
    on the old one, so a session on the new token is another bot's."""
    app = in_a_server(env)
    assert (await put(env, own_body(app))).status_code == 200
    await platforms_client(env, app.id, "the-token-before-the-reset")
    running = await other_bot(env, app)
    r = await put(env, own_body(app, revision=1, client_secret=None))
    assert code(r) == (409, "token_in_use")
    await running.close(1000)


ODD_GATEWAY = [
    httpx.Response(200, json={}),
    httpx.Response(200, text="<"),
    httpx.Response(200, json={"url": None}),
    httpx.Response(200, json={"url": ""}),
    httpx.Response(200, json={"url": 5}),
    httpx.Response(200, json={"url": "not a gateway"}),
    # #1417: urlsplit raises ValueError on the first, the second has a port that is no number.
    httpx.Response(200, json={"url": "wss://[gateway"}),
    httpx.Response(200, json={"url": "wss://gateway.discord.gg:abc"}),
    httpx.Response(200, json=["wss://gateway.discord.gg"]),
]


@pytest.mark.parametrize("answer", ODD_GATEWAY)
async def test_an_odd_gateway_answer_is_discord_unavailable(
    env: Env, answer: httpx.Response
) -> None:
    """#1258: a 200 from GET /gateway/bot without a `url` (or not JSON) is Discord not
    answering, never a 500."""
    app = in_a_server(env)

    async def odd(token: str, method: str, path: str, json: Any = None) -> httpx.Response:
        return answer

    env.deps.discord.as_bot = odd  # type: ignore[method-assign]
    assert code(await put(env, own_body(app))) == (503, "discord_unavailable")
    assert await stored(env) == []


@pytest.mark.parametrize(
    "answer",
    [
        httpx.Response(200, text="<"),
        httpx.Response(200, json={"id": None}),
        httpx.Response(200, json=[]),
    ],
)
async def test_an_odd_application_answer_is_discord_unavailable(
    env: Env, answer: httpx.Response
) -> None:
    """#1284: a 200 from GET /oauth2/applications/@me that is not JSON or has no `id` string is
    Discord not answering, never a 500 or a mismatch."""
    app = in_a_server(env)

    async def odd(method: str, path: str, **_: Any) -> httpx.Response:
        return answer

    env.deps.discord._call = odd  # type: ignore[method-assign]
    assert code(await put(env, own_body(app))) == (503, "discord_unavailable")
    assert await stored(env) == []
