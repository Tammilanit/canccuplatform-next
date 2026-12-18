"""The superadmin's approved LAN hostname for the event's wiki (contracts/tenants.md, Approved LAN
hostnames; #1264): set on the registry path, audited, removable, and in the tenant context so the
games module's wiki check may reach that one name on the event's LAN."""

from __future__ import annotations

import json

import httpx
from conftest import SUPERADMIN_HOST, Env, make_tenant, sign_in_superadmin

HOST = "alpha.example.org"
WIKI = "wiki.example.org"


async def context(env: Env) -> httpx.Response:
    async with env.module("games") as c:
        return await c.get("/internal/tenants/resolve", params={"host": HOST})


async def test_the_superadmin_approves_and_removes_the_wiki_hostname_audited(env: Env) -> None:
    await make_tenant(env.db, "alpha", HOST, admins=("u_admin",))
    sa = await sign_in_superadmin(env)
    assert (await context(env)).json().get("wiki_lan_hostname") is None
    async with env.client(SUPERADMIN_HOST) as c:
        on = await c.patch(
            "/api/tenants/registry/alpha",
            json={"revision": 1, "wiki_lan_hostname": "Wiki.Example.org"},
            headers=sa,
        )
        assert on.status_code == 200, on.text
        assert on.json()["wiki_lan_hostname"] == WIKI
        assert (await context(env)).json()["wiki_lan_hostname"] == WIKI
        off = await c.patch(
            "/api/tenants/registry/alpha",
            json={"revision": 2, "wiki_lan_hostname": None},
            headers=sa,
        )
    assert off.json()["wiki_lan_hostname"] is None
    assert (await context(env)).json()["wiki_lan_hostname"] is None
    async with env.db.tenant("alpha") as conn:
        changes = await conn.fetch(
            "SELECT changes FROM audit WHERE action = 'tenants.tenant.changed' ORDER BY time, id"
        )
    assert [json.loads(r["changes"]) for r in changes] == [
        {"wiki_lan_hostname": {"old": None, "new": WIKI}},
        {"wiki_lan_hostname": {"old": WIKI, "new": None}},
    ]


async def test_only_a_plain_hostname_is_approved(env: Env) -> None:
    await make_tenant(env.db, "alpha", HOST)
    sa = await sign_in_superadmin(env)
    async with env.client(SUPERADMIN_HOST) as c:
        for bad in ["https://wiki.example.org/", "10.0.0.5", "wiki", "*.example.org", 5]:
            r = await c.patch(
                "/api/tenants/registry/alpha",
                json={"revision": 1, "wiki_lan_hostname": bad},
                headers=sa,
            )
            assert r.status_code == 400, bad


async def test_an_event_admin_cannot_approve_it(env: Env) -> None:
    await make_tenant(env.db, "alpha", HOST, admins=("u_admin",))
    admin = env.rights.sign_in("u_admin")
    async with env.client(HOST) as c:
        r = await c.patch(
            "/api/tenants/current",
            json={"revision": 1, "wiki_lan_hostname": WIKI},
            headers=admin,
        )
    assert r.status_code == 400
    assert (await context(env)).json().get("wiki_lan_hostname") is None
