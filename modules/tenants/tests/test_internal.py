"""The internal paths: only modules of this stack, each for itself; IP mode for the kit."""

from __future__ import annotations

from conftest import Env, make_tenant


async def test_internal_paths_refuse_callers_without_a_service_identity(env: Env) -> None:
    await make_tenant(env.db, "alpha", "alpha.example.org")
    async with env.client("tenants:8080") as c:
        resolve = await c.get("/internal/tenants/resolve", params={"host": "alpha.example.org"})
        audit = await c.post("/internal/tenants/audit", json={})
        # Caddy's on-demand TLS cannot sign; `ask` tells only whether a hostname is active.
        ask = await c.get("/internal/tenants/ask", params={"domain": "alpha.example.org"})
    assert (resolve.status_code, audit.status_code) == (401, 401)
    assert resolve.json()["error"]["code"] == "service_unauthenticated"
    assert ask.status_code == 200


async def test_a_module_appends_audit_entries_only_in_its_own_name(env: Env) -> None:
    await make_tenant(env.db, "alpha", "alpha.example.org")
    entry = {
        "tenant_id": "alpha",
        "module": "screen",
        "action": "screen.device.moved",
        "target": {"type": "device", "id": "d1"},
    }
    async with env.module("bot") as c:
        forged = await c.post("/internal/tenants/audit", json=entry)
    async with env.module("screen") as c:
        own = await c.post("/internal/tenants/audit", json=entry)
    assert forged.status_code == 403
    assert forged.json()["error"]["code"] == "service_forbidden"
    assert own.status_code == 201


async def test_ip_mode_answers_the_demo_tenant_only_while_it_is_the_only_one(env: Env) -> None:
    app = env.app_with(ip_mode=True)
    await make_tenant(env.db, "demo", "demo.example.org")
    async with env.module("admin", app) as c:
        alone = await c.get("/internal/tenants/ip-mode")
    await make_tenant(env.db, "alpha", "alpha.example.org")
    async with env.module("admin", app) as c:
        two = await c.get("/internal/tenants/ip-mode")
    assert alone.status_code == 200
    assert alone.json()["tenant_id"] == "demo"
    assert two.status_code == 404


async def test_ip_mode_is_404_when_the_stack_does_not_run_it(env: Env) -> None:
    await make_tenant(env.db, "demo", "demo.example.org")
    async with env.module("admin") as c:
        off = await c.get("/internal/tenants/ip-mode")
    assert off.status_code == 404


async def test_the_modules_own_ip_literal_requests_use_the_endpoint(env: Env) -> None:
    app = env.app_with(ip_mode=True)
    await make_tenant(env.db, "demo", "demo.example.org")
    async with env.client("192.0.2.1", app) as c:
        current = await c.get("/api/tenants/current")
    assert current.status_code == 200
    assert current.json()["id"] == "demo"


async def test_a_tenant_context_by_id_answers_every_status(env: Env) -> None:
    for tid, status in (("draft-one", "draft"), ("live-one", "live"), ("old-one", "archived")):
        await make_tenant(env.db, tid, f"{tid}.example.org", status=status)
    async with env.module("screen") as c:
        found = {
            tid: await c.get(f"/internal/tenants/tenants/{tid}")
            for tid in ("draft-one", "live-one", "old-one")
        }
        by_host = await c.get("/internal/tenants/resolve", params={"host": "live-one.example.org"})
    assert {tid: r.status_code for tid, r in found.items()} == dict.fromkeys(found, 200)
    assert {tid: r.json()["status"] for tid, r in found.items()} == {
        "draft-one": "draft",
        "live-one": "live",
        "old-one": "archived",
    }
    # The same TenantContext as `resolve`, only looked up by id.
    assert found["live-one"].json() == by_host.json()


async def test_a_tenant_context_by_id_is_404_for_an_unknown_or_malformed_id(env: Env) -> None:
    await make_tenant(env.db, "alpha", "alpha.example.org")
    async with env.module("screen") as c:
        unknown = await c.get("/internal/tenants/tenants/nobody")
        malformed = await c.get("/internal/tenants/tenants/Not_An-Id")
    assert (unknown.status_code, malformed.status_code) == (404, 404)
    assert unknown.json()["error"]["code"] == "not_found"


async def test_a_tenant_context_by_id_needs_a_service_identity(env: Env) -> None:
    await make_tenant(env.db, "alpha", "alpha.example.org")
    async with env.client("tenants:8080") as c:
        unsigned = await c.get("/internal/tenants/tenants/alpha")
    async with env.client("alpha.example.org") as c:
        public_host = await c.get("/internal/tenants/tenants/alpha")
    assert unsigned.status_code == 401
    assert public_host.status_code == 401


async def test_the_settings_time_zone_save_moves_every_modules_tenant_context(env: Env) -> None:
    # #891: admin's Settings saves the time zone as this PATCH, as the event admin; every
    # module's TenantContext (resolve, and by id) then answers the new zone.
    await make_tenant(env.db, "alpha", "alpha.example.org", admins=("u_admin",))
    async with env.client("alpha.example.org") as c:
        saved = await c.patch(
            "/api/tenants/current",
            json={"time_zone": "Europe/Helsinki", "revision": 1},
            headers=env.rights.sign_in("u_admin"),
        )
    assert saved.status_code == 200, saved.text
    async with env.module("bot") as c:
        by_host = await c.get("/internal/tenants/resolve", params={"host": "alpha.example.org"})
        by_id = await c.get("/internal/tenants/tenants/alpha")
    assert by_host.json()["time_zone"] == by_id.json()["time_zone"] == "Europe/Helsinki"
    assert ("t:alpha:events:tenants", "tenants.tenant.changed") in env.events()


async def test_the_live_events_list_names_only_live_events(env: Env) -> None:
    """Admin's alert window (contracts/tenants.md, The live events): which events are live."""
    for tid, status in (("draft-one", "draft"), ("live-one", "live"), ("old-one", "archived")):
        await make_tenant(env.db, tid, f"{tid}.example.org", status=status)
    async with env.db.platform() as conn:
        await conn.execute(
            "UPDATE tenants SET ends_at = '2026-06-07T18:00:00Z' WHERE id = 'live-one'"
        )
    async with env.module("admin") as c:
        live = await c.get("/internal/tenants/tenants", params={"status": "live"})
        other = await c.get("/internal/tenants/tenants", params={"status": "soon"})
    assert live.status_code == 200
    assert [(t["tenant_id"], t["ends_at"]) for t in live.json()["tenants"]] == [
        ("live-one", "2026-06-07T18:00:00+00:00")
    ]
    assert live.json()["tenants"][0]["name"]
    assert other.status_code == 400
    async with env.module("admin") as c:
        every = await c.get("/internal/tenants/tenants", params={"status": "any"})
    # Admin's forgetting of a deleted user (#1529) reaches every event that may name them.
    assert every.status_code == 200
    assert [t["tenant_id"] for t in every.json()["tenants"]] == ["draft-one", "live-one", "old-one"]
    async with env.client("tenants:8080") as c:
        assert (
            await c.get("/internal/tenants/tenants", params={"status": "live"})
        ).status_code == 401


async def test_the_draft_events_list_names_their_doors_and_zone(env: Env) -> None:
    """Admin's reminders before the doors open (#1602): the draft events, each with its doors'
    time and its time zone."""
    for tid, status in (("draft-one", "draft"), ("live-one", "live")):
        await make_tenant(env.db, tid, f"{tid}.example.org", status=status)
    async with env.db.platform() as conn:
        await conn.execute(
            "UPDATE tenants SET starts_at = '2026-06-06T12:00:00Z', time_zone = 'Europe/Helsinki'"
            " WHERE id = 'draft-one'"
        )
    async with env.module("admin") as c:
        drafts = await c.get("/internal/tenants/tenants", params={"status": "draft"})
    assert drafts.status_code == 200
    [only] = drafts.json()["tenants"]
    assert only["tenant_id"] == "draft-one"
    assert only["starts_at"] == "2026-06-06T12:00:00+00:00"
    assert only["time_zone"] == "Europe/Helsinki"
