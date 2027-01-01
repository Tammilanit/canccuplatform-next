"""The user of a Discord account through the real `UsersReader` (#1733): the tenants module's
`GET /internal/tenants/users/by-discord/{discord_user_id}` (`UserInternal`), here a transport
that answers as the tenants module does. The Finals match messages ask it for each person."""

from __future__ import annotations

import httpx
import pytest
from lanstage_kit import SERVICE_HEADER, ServiceIdentity

from lanstage_bot.access import UsersReader

KEY = b"k" * 32
PLAYER = "200000000000000011"


def tenants(status: int, seen: list[httpx.Request]) -> UsersReader:
    def handle(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if status == 200:
            body = {"id": "u_1a", "name": "Player", "discord_user_id": PLAYER}
            return httpx.Response(200, json={**body, "privacy": {"memories_opt_in": False}})
        return httpx.Response(status, json={"error": {"code": "not_found", "message": "no"}})

    http = httpx.AsyncClient(transport=httpx.MockTransport(handle))
    return UsersReader("http://tenants:8080", ServiceIdentity("bot", KEY), http=http)


async def test_a_discord_account_with_an_account_here_is_its_user() -> None:
    seen: list[httpx.Request] = []
    assert await tenants(200, seen).by_discord(PLAYER) == "u_1a"
    [asked] = seen
    assert asked.url.path == f"/internal/tenants/users/by-discord/{PLAYER}"
    assert ServiceIdentity("tenants", KEY).verify(asked.headers[SERVICE_HEADER]) == "bot"


async def test_a_discord_account_nobody_signed_in_with_is_none() -> None:
    assert await tenants(404, []).by_discord(PLAYER) is None


async def test_the_tenants_module_away_raises_for_a_later_try() -> None:
    with pytest.raises(httpx.HTTPStatusError):
        await tenants(503, []).by_discord(PLAYER)
