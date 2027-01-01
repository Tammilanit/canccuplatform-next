"""`GET /internal/admin/users/{user_id}`: a user's name and Discord id, for the tenants module's
user read only (#879; contracts/admin.md, Settings), until #150 moves users there."""

from __future__ import annotations

import pytest
from conftest import World, owner_and_member
from test_internal_settings import signed


async def ids(world: World) -> dict[str, str]:
    return {u.name: u.id for u, _ in await world.store.list_users()}


async def test_the_tenants_module_reads_a_users_name_and_discord_id(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    await owner_and_member(world, caplog)
    aino = (await ids(world))["Aino"]
    r = await world.internal.get(f"/internal/admin/users/{aino}", headers=signed("tenants"))
    assert r.status_code == 200
    assert r.json() == {"id": aino, "name": "Aino", "discord_user_id": "2002", "look": None}
    await world.auth.looks.set(aino, "light")
    r = await world.internal.get(f"/internal/admin/users/{aino}", headers=signed("tenants"))
    assert r.json()["look"] == "light"


async def test_an_unknown_or_malformed_user_is_404(world: World) -> None:
    for user_id in ("u_nobody", "not-a-user-id"):
        r = await world.internal.get(f"/internal/admin/users/{user_id}", headers=signed("tenants"))
        assert (r.status_code, r.json()["error"]["code"]) == (404, "not_found")


async def test_another_module_or_an_unsigned_call_is_refused(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    await owner_and_member(world, caplog)
    path = f"/internal/admin/users/{(await ids(world))['Aino']}"
    # The bot reads Discord ids through the tenants module's contract, never here.
    other = await world.internal.get(path, headers=signed("bot"))
    unsigned = await world.internal.get(path)
    assert (other.status_code, other.json()["error"]["code"]) == (403, "service_forbidden")
    assert unsigned.status_code == 401


async def test_the_tenants_module_reads_the_user_of_a_discord_account(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    """Additive (#1733): the bot asks the tenants module whether a Finals player has an account,
    which asks here until #150."""
    await owner_and_member(world, caplog)
    aino = (await ids(world))["Aino"]
    path = "/internal/admin/users/by-discord/2002"
    r = await world.internal.get(path, headers=signed("tenants"))
    assert r.status_code == 200
    assert r.json() == {"id": aino, "name": "Aino", "discord_user_id": "2002", "look": None}
    nobody = await world.internal.get(
        "/internal/admin/users/by-discord/9999", headers=signed("tenants")
    )
    assert (nobody.status_code, nobody.json()["error"]["code"]) == (404, "not_found")
    other = await world.internal.get(path, headers=signed("bot"))
    assert (other.status_code, other.json()["error"]["code"]) == (403, "service_forbidden")
