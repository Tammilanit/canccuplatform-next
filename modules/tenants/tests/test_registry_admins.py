"""A new event's first admins (#1616; contracts/tenants.md, Superadmin): anyone admin knows,
named by their platform user id on `POST /api/tenants/registry`, gets the event-admin role and
nothing on the superadmin hostname; an id admin does not know makes no event."""

from __future__ import annotations

from typing import Any

from conftest import SUPERADMIN_HOST, Env, make_user, sign_in_superadmin

from lanstage_tenants.users import AdminUser

HOST = "alpha.example.test"


def event(tid: str = "alpha", *admins: str) -> dict[str, Any]:
    return {"id": tid, "name": "Alpha", "time_zone": "UTC", "admin_user_ids": list(admins)}


async def create(env: Env, body: dict[str, Any]) -> Any:
    sa = await sign_in_superadmin(env)
    async with env.client(SUPERADMIN_HOST) as client:
        return await client.post("/api/tenants/registry", json=body, headers=sa)


async def written(env: Env) -> tuple[list[str], list[str], list[str]]:
    """The tenants, the user rows other than the superadmin's, and the event admins of alpha."""
    async with env.db.platform() as conn:
        tenants = [r["id"] for r in await conn.fetch("SELECT id FROM tenants ORDER BY id")]
        users = [
            r["id"]
            for r in await conn.fetch("SELECT id FROM users WHERE id <> 'u_super' ORDER BY id")
        ]
    async with env.db.tenant("alpha") as conn:
        admins = [r["user_id"] for r in await conn.fetch("SELECT user_id FROM event_admins")]
    return tenants, users, admins


async def test_someone_admin_knows_without_a_row_becomes_the_first_admin(env: Env) -> None:
    env.users.users["u_org"] = AdminUser("u_org", "Organiser", "4004")
    created = await create(env, event("alpha", "u_org"))
    assert created.status_code == 201
    async with env.db.platform() as conn:
        row = await conn.fetchrow(
            "SELECT discord_id, name, superadmin, mfa_enabled FROM users WHERE id = 'u_org'"
        )
    assert dict(row) == {
        "discord_id": "4004",
        "name": "Organiser",
        "superadmin": False,
        "mfa_enabled": False,
    }
    assert await written(env) == (["alpha"], ["u_org"], ["u_org"])
    assert ("t:alpha:events:tenants", "tenants.admin.added") in env.events()

    # The role alone opens the event's admin paths: the session holds no right of its own.
    async with env.db.tenant("alpha") as conn:
        await conn.execute(
            "INSERT INTO hostnames (hostname, tenant_id, kind, status, is_primary)"
            " VALUES ($1, 'alpha', 'custom', 'active', true)",
            HOST,
        )
    organiser = env.rights.sign_in("u_org")
    async with env.client(HOST) as client:
        audit = await client.get("/api/tenants/current/audit", headers=organiser)
        assert audit.status_code == 200
        assert "tenants.admin.added" in [e["action"] for e in audit.json()["entries"]]


async def test_naming_someone_makes_them_no_superadmin(env: Env) -> None:
    env.users.users["u_org"] = AdminUser("u_org", "Organiser", "4004")
    assert (await create(env, event("alpha", "u_org"))).status_code == 201
    # Even with admin's word that this is a platform session with two-factor.
    organiser = env.rights.sign_in("u_org", superadmin=True)
    async with env.client(SUPERADMIN_HOST) as client:
        refused = await client.get("/api/tenants/registry", headers=organiser)
        assert (refused.status_code, refused.json()["error"]["code"]) == (
            403,
            "superadmin_required",
        )
    async with env.module("admin") as admin:
        flags = await admin.get("/internal/tenants/superadmins/u_org")
        assert flags.json() == {"superadmin": False, "mfa_enabled": False}
        signed_in = await admin.post(
            "/internal/tenants/superadmins/sign-in",
            json={
                "user_id": "u_org",
                "discord_user_id": "4004",
                "name": "Organiser",
                "mfa_enabled": True,
            },
        )
        assert signed_in.json() == {"superadmin": False, "mfa_enabled": False}


async def test_an_unknown_id_makes_no_event_and_no_row(env: Env) -> None:
    env.users.users["u_org"] = AdminUser("u_org", "Organiser", "4004")
    refused = await create(env, event("alpha", "u_org", "u_unknown"))
    assert (refused.status_code, refused.json()["error"]["code"]) == (404, "not_found")
    assert await written(env) == ([], [], [])
    assert env.events() == []


async def test_an_id_that_is_no_user_id_is_not_found(env: Env) -> None:
    # It never reaches admin's URL as a path.
    env.users.users["../u_org"] = AdminUser("../u_org", "Organiser", "4004")
    refused = await create(env, event("alpha", "../u_org"))
    assert refused.status_code == 404
    assert await written(env) == ([], [], [])


async def test_admin_down_makes_no_event(env: Env) -> None:
    env.users.down = True
    refused = await create(env, event("alpha", "u_org"))
    assert (refused.status_code, refused.json()["error"]["code"]) == (503, "unavailable")
    assert await written(env) == ([], [], [])


async def test_someone_with_a_row_needs_no_word_from_admin(env: Env) -> None:
    async with env.db.platform() as conn:
        await make_user(conn, "u_known")
    env.users.down = True
    assert (await create(env, event("alpha", "u_known"))).status_code == 201
    assert await written(env) == (["alpha"], ["u_known"], ["u_known"])


async def test_a_row_of_their_discord_id_under_another_id_takes_their_id(env: Env) -> None:
    # The shell's row (seed.add_superadmin) of someone who has not signed in on the superadmin
    # hostname yet: it is theirs, as their sign-in there would make it.
    async with env.db.platform() as conn:
        await conn.execute(
            "INSERT INTO users (id, discord_id, name, superadmin, audit_ref)"
            " VALUES ('u_shell', '4004', 'Shell', true, 'aud_shell')"
        )
    env.users.users["u_org"] = AdminUser("u_org", "Organiser", "4004")
    assert (await create(env, event("alpha", "u_org"))).status_code == 201
    assert await written(env) == (["alpha"], ["u_org"], ["u_org"])
    async with env.db.platform() as conn:
        row = await conn.fetchrow("SELECT superadmin, mfa_enabled FROM users WHERE id = 'u_org'")
    # The shell's flag stays; two-factor still opens nothing until they sign in there.
    assert (row["superadmin"], row["mfa_enabled"]) == (True, False)


async def test_a_row_of_their_discord_id_another_event_names_refuses(env: Env) -> None:
    async with env.db.platform() as conn:
        await conn.execute(
            "INSERT INTO users (id, discord_id, name, audit_ref)"
            " VALUES ('u_shell', '4004', 'Shell', 'aud_shell')"
        )
    assert (await create(env, event("beta", "u_shell"))).status_code == 201
    env.users.users["u_org"] = AdminUser("u_org", "Organiser", "4004")
    refused = await create(env, event("alpha", "u_org"))
    assert (refused.status_code, refused.json()["error"]["code"]) == (409, "user_conflict")
    async with env.db.platform() as conn:
        tenants = [r["id"] for r in await conn.fetch("SELECT id FROM tenants ORDER BY id")]
        ids = [r["id"] for r in await conn.fetch("SELECT id FROM users WHERE discord_id = '4004'")]
    assert (tenants, ids) == (["beta"], ["u_shell"])
