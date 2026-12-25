"""The superadmins (#1301; contracts/tenants.md, Superadmin): the record admin's sign-in on the
superadmin hostname keeps here, the flag admin reads for each platform session, and the
superadmins paths with their guard."""

from __future__ import annotations

import asyncio
import json
from typing import Any

import pytest
from conftest import SUPERADMIN_HOST, Env, make_tenant, make_user, sign_in_superadmin

from lanstage_tenants import seed
from lanstage_tenants.users import AdminUser

TENANT_HOST = "demo.example.test"


def record(user_id: str, discord_id: str, *, mfa: bool = True) -> dict[str, Any]:
    return {
        "user_id": user_id,
        "discord_user_id": discord_id,
        "name": f"Name {discord_id}",
        "mfa_enabled": mfa,
    }


async def platform_audit(env: Env) -> list[tuple[str, dict[str, Any], dict[str, Any]]]:
    async with env.db.platform() as conn:
        rows = await conn.fetch("SELECT action, target, actor FROM platform_audit ORDER BY time")
    return [(r["action"], json.loads(r["target"]), json.loads(r["actor"])) for r in rows]


async def test_only_admin_records_a_sign_in(env: Env) -> None:
    async with env.module("screen") as screen:
        answer = await screen.post(
            "/internal/tenants/superadmins/sign-in", json=record("u_a1", "1001")
        )
        assert (answer.status_code, answer.json()["error"]["code"]) == (403, "service_forbidden")
        read = await screen.get("/internal/tenants/superadmins/u_a1")
        assert read.status_code == 403


async def test_the_shells_superadmin_takes_the_platform_user_id_at_sign_in(env: Env) -> None:
    made = await seed.add_superadmin(env.db, "1001", "From the shell")
    async with env.module("admin") as admin:
        first = await admin.post(
            "/internal/tenants/superadmins/sign-in", json=record("u_a1", "1001")
        )
        assert first.status_code == 200
        assert first.json() == {"superadmin": True, "mfa_enabled": True}
        read = await admin.get("/internal/tenants/superadmins/u_a1")
        assert read.json() == {"superadmin": True, "mfa_enabled": True}
        assert (await admin.get(f"/internal/tenants/superadmins/{made}")).json() == {
            "superadmin": False,
            "mfa_enabled": False,
        }
    async with env.db.platform() as conn:
        row = await conn.fetchrow(
            "SELECT id, name, mfa_enabled FROM users WHERE discord_id = '1001'"
        )
    assert (row["id"], row["name"], row["mfa_enabled"]) == ("u_a1", "Name 1001", True)


async def test_a_sign_in_records_two_factor_as_discord_reports_it(env: Env) -> None:
    await seed.add_superadmin(env.db, "1001", "From the shell")
    async with env.module("admin") as admin:
        path = "/internal/tenants/superadmins/sign-in"
        assert (await admin.post(path, json=record("u_a1", "1001"))).status_code == 200
        off = await admin.post(path, json=record("u_a1", "1001", mfa=False))
        assert off.json() == {"superadmin": True, "mfa_enabled": False}
        # Anyone on the tailnet may try: someone who is no superadmin leaves no row (#1589).
        other = await admin.post(path, json=record("u_b2", "2002"))
        assert other.json() == {"superadmin": False, "mfa_enabled": False}
        assert (await admin.get("/internal/tenants/superadmins/u_nobody")).json() == {
            "superadmin": False,
            "mfa_enabled": False,
        }
    async with env.db.platform() as conn:
        assert await conn.fetchval("SELECT count(*) FROM users WHERE discord_id = '2002'") == 0


async def test_a_removed_superadmin_who_signs_in_is_refused_and_left_as_is(env: Env) -> None:
    async with env.db.platform() as conn:
        await conn.execute(
            "INSERT INTO users (id, discord_id, name, superadmin, mfa_enabled, audit_ref)"
            " VALUES ('u_gone', '4004', 'Gone', false, true, 'aud_gone')"
        )
    async with env.module("admin") as admin:
        answer = await admin.post(
            "/internal/tenants/superadmins/sign-in", json=record("u_gone", "4004", mfa=False)
        )
    assert answer.json() == {"superadmin": False, "mfa_enabled": False}
    async with env.db.platform() as conn:
        row = await conn.fetchrow("SELECT name, superadmin, mfa_enabled FROM users")
    assert (row["name"], row["superadmin"], row["mfa_enabled"]) == ("Gone", False, True)


async def test_a_sign_in_record_is_checked(env: Env) -> None:
    async with env.module("admin") as admin:
        path = "/internal/tenants/superadmins/sign-in"
        for bad in (
            {**record("u_a1", "1001"), "mfa_enabled": "yes"},
            {**record("u_a1", "1001"), "discord_user_id": "not-a-snowflake"},
            {**record("u_a1", "1001"), "user_id": "admin"},
            {**record("u_a1", "1001"), "name": ""},
            ["u_a1"],
        ):
            answer = await admin.post(path, json=bad)
            assert (answer.status_code, answer.json()["error"]["code"]) == (400, "invalid_request")


async def test_superadmins_answer_only_on_the_superadmin_hostname(env: Env) -> None:
    sa = await sign_in_superadmin(env)
    await make_tenant(env.db, "demo", TENANT_HOST)
    async with env.client(TENANT_HOST) as tenant:
        assert (await tenant.get("/api/tenants/superadmins", headers=sa)).status_code == 404
        assert (await tenant.put("/api/tenants/superadmins/u_x", headers=sa)).status_code == 404


async def test_a_tenant_session_of_a_superadmin_is_refused_on_the_superadmin_hostname(
    env: Env,
) -> None:
    # The flag and two-factor are on the row, but admin did not say `superadmin`: the session was
    # made on another hostname (contracts/admin.md, Session and rights).
    async with env.db.platform() as conn:
        await make_user(conn, "u_super", superadmin=True)
    tenant_session = env.rights.sign_in("u_super")
    async with env.client(SUPERADMIN_HOST) as client:
        answer = await client.get("/api/tenants/superadmins", headers=tenant_session)
        assert (answer.status_code, answer.json()["error"]["code"]) == (403, "superadmin_required")
        registry = await client.get("/api/tenants/registry", headers=tenant_session)
        assert registry.status_code == 403
        assert (await client.get("/api/tenants/superadmins")).status_code == 401


async def test_a_superadmin_lists_adds_and_removes_superadmins(env: Env) -> None:
    sa = await sign_in_superadmin(env)
    async with env.db.platform() as conn:
        await make_user(conn, "u_new")
        await make_user(conn, "u_nomfa", mfa=False)
    env.users.users["u_stranger"] = AdminUser("u_stranger", "Stranger", "3003")
    async with env.client(SUPERADMIN_HOST) as client:
        listed = await client.get("/api/tenants/superadmins", headers=sa)
        assert listed.json() == {"superadmins": [{"id": "u_super", "name": "u_super"}]}

        added = await client.put("/api/tenants/superadmins/u_new", headers=sa)
        assert (added.status_code, added.json()) == (200, {"id": "u_new", "name": "u_new"})
        again = await client.put("/api/tenants/superadmins/u_new", headers=sa)
        assert again.status_code == 200

        # Without two-factor, or known to the platform but never signed in here: added, and a
        # superadmin only once they sign in here with two-factor on (#1589).
        no_mfa = await client.put("/api/tenants/superadmins/u_nomfa", headers=sa)
        assert (no_mfa.status_code, no_mfa.json()) == (200, {"id": "u_nomfa", "name": "u_nomfa"})
        stranger = await client.put("/api/tenants/superadmins/u_stranger", headers=sa)
        assert (stranger.status_code, stranger.json()) == (
            200,
            {"id": "u_stranger", "name": "Stranger"},
        )
        unknown = await client.put("/api/tenants/superadmins/u_unknown", headers=sa)
        assert unknown.status_code == 404

        listed = await client.get("/api/tenants/superadmins", headers=sa)
        # By name: "Stranger" before the ids the others are named by.
        assert [u["id"] for u in listed.json()["superadmins"]] == [
            "u_stranger",
            "u_new",
            "u_nomfa",
            "u_super",
        ]

        removed = await client.delete("/api/tenants/superadmins/u_new", headers=sa)
        assert removed.status_code == 204
        gone = await client.delete("/api/tenants/superadmins/u_new", headers=sa)
        assert gone.status_code == 404
    audit = await platform_audit(env)
    assert [(a, t) for a, t, _ in audit] == [
        ("tenants.superadmin.added", {"type": "user", "id": "u_new"}),
        ("tenants.superadmin.added", {"type": "user", "id": "u_nomfa"}),
        ("tenants.superadmin.added", {"type": "user", "id": "u_stranger"}),
        ("tenants.superadmin.removed", {"type": "user", "id": "u_new"}),
    ]
    assert all(actor["superadmin"] and actor["ref"] == "aud_u_super" for _, _, actor in audit)


async def test_someone_added_before_two_factor_is_no_superadmin_until_they_sign_in_with_it(
    env: Env,
) -> None:
    sa = await sign_in_superadmin(env)
    env.users.users["u_stranger"] = AdminUser("u_stranger", "Stranger", "3003")
    async with env.client(SUPERADMIN_HOST) as client:
        assert (await client.put("/api/tenants/superadmins/u_stranger", headers=sa)).is_success
    async with env.db.platform() as conn:
        row = await conn.fetchrow(
            "SELECT discord_id, mfa_enabled FROM users WHERE id = 'u_stranger'"
        )
    assert (row["discord_id"], row["mfa_enabled"]) == ("3003", False)
    # Even with admin's word, the row's two-factor decides.
    stranger = env.rights.sign_in("u_stranger", superadmin=True)
    path = "/internal/tenants/superadmins/sign-in"
    async with env.client(SUPERADMIN_HOST) as client:
        refused = await client.get("/api/tenants/superadmins", headers=stranger)
        assert (refused.status_code, refused.json()["error"]["code"]) == (403, "mfa_required")
    async with env.module("admin") as admin:
        flags = await admin.get("/internal/tenants/superadmins/u_stranger")
        assert flags.json() == {"superadmin": True, "mfa_enabled": False}
        without = await admin.post(path, json=record("u_stranger", "3003", mfa=False))
        assert without.json() == {"superadmin": True, "mfa_enabled": False}
        signed_in = await admin.post(path, json=record("u_stranger", "3003"))
        assert signed_in.json() == {"superadmin": True, "mfa_enabled": True}
    async with env.client(SUPERADMIN_HOST) as client:
        assert (await client.get("/api/tenants/superadmins", headers=stranger)).status_code == 200


async def test_adding_someone_whose_discord_id_has_a_row_under_another_id_flags_that_row(
    env: Env,
) -> None:
    # A row an earlier sign-in left (before #1589 a refused one wrote one) under another id.
    sa = await sign_in_superadmin(env)
    async with env.db.platform() as conn:
        await conn.execute(
            "INSERT INTO users (id, discord_id, name, audit_ref)"
            " VALUES ('u_old', '3003', 'Old', 'aud_old')"
        )
    env.users.users["u_stranger"] = AdminUser("u_stranger", "Stranger", "3003")
    async with env.client(SUPERADMIN_HOST) as client:
        assert (await client.put("/api/tenants/superadmins/u_stranger", headers=sa)).is_success
    async with env.module("admin") as admin:
        signed_in = await admin.post(
            "/internal/tenants/superadmins/sign-in", json=record("u_stranger", "3003")
        )
    assert signed_in.json() == {"superadmin": True, "mfa_enabled": True}
    async with env.db.platform() as conn:
        ids = await conn.fetch("SELECT id FROM users WHERE discord_id = '3003'")
    assert [r["id"] for r in ids] == ["u_stranger"]


async def test_a_removed_superadmin_is_refused_with_a_still_cached_session(env: Env) -> None:
    # Admin's `superadmin` is cached for up to 30 s, so the row decides too: a removal holds at
    # once (contracts/admin.md, Session and rights).
    sa = await sign_in_superadmin(env)
    async with env.db.platform() as conn:
        await make_user(conn, "u_a", superadmin=True)
    a = env.rights.sign_in("u_a", superadmin=True)
    async with env.client(SUPERADMIN_HOST) as client:
        assert (await client.delete("/api/tenants/superadmins/u_a", headers=sa)).status_code == 204
        assert env.rights.forgotten == ["u_a"]
        for answer in (
            await client.put("/api/tenants/superadmins/u_a", headers=a),
            await client.delete("/api/tenants/superadmins/u_super", headers=a),
            await client.get("/api/tenants/superadmins", headers=a),
        ):
            assert (answer.status_code, answer.json()["error"]["code"]) == (
                403,
                "superadmin_required",
            )
    async with env.db.platform() as conn:
        flags = await conn.fetch("SELECT id FROM users WHERE superadmin ORDER BY id")
    assert [r["id"] for r in flags] == ["u_super"]


async def test_the_last_superadmin_cannot_be_removed(env: Env) -> None:
    sa = await sign_in_superadmin(env)
    async with env.client(SUPERADMIN_HOST) as client:
        last = await client.delete("/api/tenants/superadmins/u_super", headers=sa)
        assert (last.status_code, last.json()["error"]["code"]) == (409, "last_superadmin")
    async with env.db.platform() as conn:
        assert await conn.fetchval("SELECT superadmin FROM users WHERE id = 'u_super'")
    assert await platform_audit(env) == []


async def test_a_superadmin_the_shell_added_who_never_signed_in_is_not_the_one_left(
    env: Env,
) -> None:
    # The shell's row has no two-factor until its person signs in here: it cannot sign in yet.
    sa = await sign_in_superadmin(env)
    await seed.add_superadmin(env.db, "1001", "From the shell")
    async with env.client(SUPERADMIN_HOST) as client:
        last = await client.delete("/api/tenants/superadmins/u_super", headers=sa)
        assert (last.status_code, last.json()["error"]["code"]) == (409, "last_superadmin")
    async with env.db.platform() as conn:
        await make_user(conn, "u_two", superadmin=True)
    async with env.client(SUPERADMIN_HOST) as client:
        removed = await client.delete("/api/tenants/superadmins/u_super", headers=sa)
        assert removed.status_code == 204


async def test_a_shell_id_an_event_names_as_admin_stays_and_the_sign_in_is_no_superadmins(
    env: Env,
) -> None:
    made = await seed.add_superadmin(env.db, "1001", "From the shell")
    await make_tenant(env.db, "demo", TENANT_HOST)
    async with env.db.tenant("demo") as conn:
        await conn.execute("INSERT INTO event_admins (user_id) VALUES ($1)", made)
    async with env.module("admin") as admin:
        answer = await admin.post(
            "/internal/tenants/superadmins/sign-in", json=record("u_a1", "1001")
        )
    assert answer.json() == {"superadmin": False, "mfa_enabled": False}
    async with env.db.platform() as conn:
        assert await conn.fetchval("SELECT id FROM users WHERE discord_id = '1001'") == made


async def test_two_first_sign_ins_of_a_shell_superadmin_at_once_both_answer(env: Env) -> None:
    # Both lock the shell's row; the second finds it already adopted.
    await seed.add_superadmin(env.db, "1001", "From the shell")
    path = "/internal/tenants/superadmins/sign-in"
    async with env.module("admin") as admin:
        both = await asyncio.gather(
            admin.post(path, json=record("u_a1", "1001")),
            admin.post(path, json=record("u_a1", "1001")),
        )
    assert [a.json() for a in both] == [{"superadmin": True, "mfa_enabled": True}] * 2
    async with env.db.platform() as conn:
        assert [r["id"] for r in await conn.fetch("SELECT id FROM users")] == ["u_a1"]


@pytest.mark.parametrize("discord_id", [" 1001", "1001\n", "someone", ""])
async def test_the_shell_refuses_what_is_no_discord_id(env: Env, discord_id: str) -> None:
    # A sign-in matches the exact Discord id, so such a row would never match anyone.
    with pytest.raises(ValueError, match="a Discord id"):
        await seed.add_superadmin(env.db, discord_id, "From the shell")
    async with env.db.platform() as conn:
        assert await conn.fetchval("SELECT count(*) FROM users") == 0


def test_the_shell_command_refuses_it_before_it_connects(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from lanstage_tenants import __main__ as shell

    argv = ["lanstage_tenants", "superadmin", "add", "--discord-id", "some one", "--name", "X"]
    monkeypatch.setattr("sys.argv", argv)
    with pytest.raises(SystemExit) as exit_:
        shell.main()
    assert exit_.value.code == 2
    assert "a Discord id" in capsys.readouterr().err
