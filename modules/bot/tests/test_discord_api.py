"""The one-off Discord calls of the connection (contracts/bot.md): a rate limit is Discord being
busy, never a wrong credential (#888)."""

from __future__ import annotations

import httpx
import pytest

from lanstage_bot.discord_api import DiscordApi, DiscordRefused


def answering(status: int) -> DiscordApi:
    def reply(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status, json={"message": "x", "retry_after": 1.0})

    http = httpx.AsyncClient(transport=httpx.MockTransport(reply))
    return DiscordApi(http, "https://discord.test/api/v10")


async def test_a_rate_limited_secret_check_is_discord_unavailable() -> None:
    with pytest.raises(DiscordRefused) as refused:
        await answering(429).check_secret("100000000000000002", "a-secret-of-16-chars")
    assert refused.value.code == "discord_unavailable"


async def test_a_refused_secret_is_client_secret_invalid() -> None:
    with pytest.raises(DiscordRefused) as refused:
        await answering(401).check_secret("100000000000000002", "a-secret-of-16-chars")
    assert refused.value.code == "client_secret_invalid"


async def test_a_rate_limited_bind_check_is_discord_unavailable() -> None:
    """A bind's reads of the person and of the bot's guild: a 429 says nothing of the code nor of
    where the bot is."""
    api = answering(429)
    for check in (api.person("a-bearer"), api.bot_in_guild("a-token", "100000000000000005")):
        with pytest.raises(DiscordRefused) as refused:
            await check
        assert refused.value.code == "discord_unavailable"
