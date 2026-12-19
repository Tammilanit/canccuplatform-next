"""The dev sign-in (#1035, contracts/admin.md, Dev only: sign-in for dev tools): on a dev server a
dev tool on the tailnet, or the tournament's test run, gets a session as a simulated member or
player, as the Test crew or as the crew lead, without Discord, and a run's revoke ends them."""

from __future__ import annotations

import json
from typing import Any

import pytest
from conftest import World, owner_and_member
from lanstage_kit import KitError
from test_internal_settings import signed

from lanstage_admin.auth import Auth
from lanstage_admin.dev_sign_in_db import MemoryDevStore

MINT = "/api/admin/dev/sessions"
INTERNAL_REVOKE = "/internal/admin/dev/runs/r1/revoke"
TAILNET = {"x-forwarded-for": "100.101.102.103"}
TAILNET_V6 = {"x-forwarded-for": "fd7a:115c:a1e0::1"}
INTERNET = {"x-forwarded-for": "203.0.113.9"}
TOURNAMENT = {"tournament.crew.manage", "matches.run.read", "matches.run.manage"}
# The crew preset also ignores what is no game at a LAN (#1262) and writes the games' notes
# (#1264); the lead's preset does neither.
CREW = TOURNAMENT | {"games.ignore.write", "games.notes.write"}
LEAD = TOURNAMENT | {"tournament.settings.write"}


def rights_events(world: World) -> list[dict[str, Any]]:
    events = [json.loads(c.fields["event"]) for c in world.streams.calls]
    return [e["data"] for e in events if e["type"] == "admin.rights.changed"]


def revoke_path(run: str) -> str:
    return f"/api/admin/dev/runs/{run}/revoke"


async def mint(world: World, body: dict[str, Any], headers: dict[str, str] = TAILNET) -> Any:
    r = await world.client.post(MINT, json=body, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()


async def session_of(world: World, cookie: str) -> tuple[int, Any]:
    r = await world.browser(cookie).get("/api/admin/session")
    return r.status_code, r.json()


async def test_a_simulated_member_and_player_sign_in_without_rights(world: World) -> None:
    for role, user in (("member", "sim-r1-1"), ("player", "sim-r1-2")):
        body = await mint(world, {"run": "r1", "role": role, "user_id": user})
        assert body["user"] == {"id": user, "name": user}
        assert body["rights"] == []
        status, session = await session_of(world, body["session"])
        assert status == 200
        assert session["user"]["id"] == user and session["rights"] == []
    # Made on the fly as members: someone who signed in.
    assert {"sim-r1-1", "sim-r1-2"} <= {u.id for u, _ in await world.auth.users()}


async def test_the_test_crew_and_the_crew_lead_hold_the_tournament_presets(
    world: World,
) -> None:
    crew = await mint(world, {"run": "r1", "role": "crew"})
    assert crew["user"] == {"id": "test-crew", "name": "Test crew"}
    assert set(crew["rights"]) == CREW
    world.checker._cache.clear()
    assert await world.checker.check(f"lanstage_session={crew['session']}", "matches.run.manage")
    lead = await mint(world, {"run": "r1", "role": "lead", "user_id": "test-crew"})
    assert set(lead["rights"]) == LEAD
    _, session = await session_of(world, lead["session"])
    assert set(session["rights"]) == LEAD
    # One Test crew: its rights are the last role it was signed in as, in every session it holds.
    _, earlier = await session_of(world, crew["session"])
    assert set(earlier["rights"]) == LEAD


async def test_a_new_grant_drops_the_cached_answers_of_the_test_crew(world: World) -> None:
    crew = await mint(world, {"run": "r1", "role": "crew"})
    cookie = f"lanstage_session={crew['session']}"
    await world.checker.check(cookie, "matches.run.read")  # cached
    await mint(world, {"run": "r1", "role": "lead"})
    assert "tournament.settings.write" in (await world.checker.session(cookie)).rights
    changed = rights_events(world)
    assert changed[-1]["user_id"] == "test-crew"
    assert set(changed[-1]["rights"]) == LEAD


@pytest.mark.parametrize(
    "body",
    [
        {"run": "r1", "role": "member", "user_id": "u_someone"},
        {"run": "r1", "role": "member", "user_id": "test-crew"},
        {"run": "r1", "role": "member"},
        {"run": "r1", "role": "member", "user_id": "sim-r2-1"},  # another run's
        {"run": "r1", "role": "crew", "user_id": "sim-r1-1"},  # crew rights only for the Test crew
        {"run": "r1", "role": "owner"},
        {"run": "R 1", "role": "member", "user_id": "sim-R 1-1"},
        {"role": "member", "user_id": "sim-r1-1"},
        {"run": "r1", "existing_user": "u_x", "role": "member"},
        {"run": "r1", "role": "crew", "rights": ["admin.rights.write"]},
    ],
)
async def test_any_other_user_or_role_is_refused(world: World, body: dict[str, Any]) -> None:
    r = await world.client.post(MINT, json=body, headers=TAILNET)
    assert r.status_code == 400, r.text
    assert r.json()["error"]["code"] == "invalid_request"
    assert await world.auth.users() == []


async def test_an_existing_user_only_when_asked_for_explicitly(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    await owner_and_member(world, caplog)
    users = {u.name: (u, role) for u, role in await world.auth.users()}
    olli, role = users["Olli"]
    assert role == "owner"
    body = await mint(world, {"run": "r1", "existing_user": olli.id})
    assert body["user"] == {"id": olli.id, "name": "Olli"}
    assert "admin.rights.write" in body["rights"]  # their own role's, nothing granted
    r = await world.client.post(
        MINT, json={"run": "r1", "existing_user": "u_nobody"}, headers=TAILNET
    )
    assert r.status_code == 404


async def test_revoke_ends_the_runs_sessions_and_the_test_crews_rights(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    await owner_and_member(world, caplog)
    olli = next(u for u, role in await world.auth.users() if role == "owner")
    sim = await mint(world, {"run": "r1", "role": "player", "user_id": "sim-r1-1"})
    crew = await mint(world, {"run": "r1", "role": "lead"})
    own = await mint(world, {"run": "r1", "existing_user": olli.id})
    other = await mint(world, {"run": "r2", "role": "member", "user_id": "sim-r2-1"})
    cached = f"lanstage_session={crew['session']}"
    await world.checker.check(cached, "tournament.settings.write")
    r = await world.client.post(revoke_path("r1"), headers=TAILNET)
    assert r.status_code == 200, r.text
    assert sorted(r.json()["ended"]) == sorted(["sim-r1-1", "test-crew", olli.id])
    for gone in (sim, crew, own):
        assert (await session_of(world, gone["session"]))[0] == 401
    with pytest.raises(KitError):
        await world.checker.check(cached, "tournament.settings.write")
    assert (await session_of(world, other["session"]))[0] == 200
    ids = {u.id for u, _ in await world.auth.users()}
    assert "sim-r1-1" not in ids and "sim-r2-1" in ids and olli.id in ids
    # The Test crew holds nothing until a run signs it in again.
    again = await mint(world, {"run": "r3", "role": "member", "user_id": "sim-r3-1"})
    assert again["rights"] == []
    user = await world.auth.user("test-crew")
    assert user is not None
    changed = rights_events(world)
    assert {"user_id": "test-crew", "rights": [], "actor_user_id": "dev-sign-in"} in changed
    # A second revoke ends nothing more.
    r = await world.client.post(revoke_path("r1"), headers=TAILNET)
    assert r.json() == {"ended": []}


# The guard: dev only, and only over the tailnet.


async def test_refused_when_the_version_is_not_dev(world: World) -> None:
    world.dev.version = "1.4.0"
    r = await world.client.post(MINT, json={"run": "r1", "role": "crew"}, headers=TAILNET)
    assert r.status_code == 404
    assert (await world.client.post(revoke_path("r1"), headers=TAILNET)).status_code == 404
    internal = await world.internal.post(
        "/internal/admin/dev/sessions",
        json={"run": "r1", "role": "crew"},
        headers=signed("tournament"),
    )
    assert internal.status_code == 404
    assert await world.auth.users() == []


@pytest.mark.parametrize("headers", [INTERNET, {}, {"x-forwarded-for": "100.64.0.1, 203.0.113.9"}])
async def test_refused_from_outside_the_tailnet(world: World, headers: dict[str, str]) -> None:
    r = await world.client.post(MINT, json={"run": "r1", "role": "crew"}, headers=headers)
    assert r.status_code == 403
    assert r.json()["error"]["code"] == "not_on_tailnet"
    assert (await world.client.post(revoke_path("r1"), headers=headers)).status_code == 403
    assert await world.auth.users() == []


async def test_a_tailnet_address_over_ipv6_passes(world: World) -> None:
    await mint(world, {"run": "r1", "role": "member", "user_id": "sim-r1-1"}, TAILNET_V6)


async def test_the_tournament_mints_and_revokes_on_the_internal_address(world: World) -> None:
    r = await world.internal.post(
        "/internal/admin/dev/sessions",
        json={"run": "r1", "role": "member", "user_id": "sim-r1-1"},
        headers=signed("tournament"),
    )
    assert r.status_code == 201, r.text
    assert (await session_of(world, r.json()["session"]))[0] == 200
    r = await world.internal.post(INTERNAL_REVOKE, headers=signed("tournament"))
    assert r.json() == {"ended": ["sim-r1-1"]}
    for caller in ("pizza", "notify"):
        refused = await world.internal.post(
            "/internal/admin/dev/sessions",
            json={"run": "r1", "role": "crew"},
            headers=signed(caller),
        )
        assert refused.status_code == 403
    proxied = await world.internal.post(
        "/internal/admin/dev/sessions",
        json={"run": "r1", "role": "crew"},
        headers={**signed("tournament"), "X-Forwarded-For": "203.0.113.9"},
    )
    assert proxied.status_code == 403
    unsigned = await world.internal.post(INTERNAL_REVOKE)
    assert unsigned.status_code == 401


async def test_without_the_dev_store_a_grant_gives_no_rights(world: World) -> None:
    """Outside dev, main.py gives Auth no dev store: a grant left in the table counts for
    nothing."""
    crew = await mint(world, {"run": "r1", "role": "crew"})
    plain = Auth(world.store, world.auth.bus, None, None, now=world.auth.now)
    session = await plain.session(crew["session"])
    assert session.rights == frozenset()
    assert isinstance(world.auth.dev, MemoryDevStore)
