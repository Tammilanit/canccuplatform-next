"""Admin's readiness read (contracts/tenants.md, For admin; #1599): the venue's Wi-Fi name and
password, and the doors' time."""

from __future__ import annotations

import json
from typing import Any

from conftest import Env, make_tenant

URL = "/internal/tenants/readiness"
HOST = "alpha.example.org"


async def _checks(env: Env, tid: str = "alpha") -> dict[str, dict[str, Any]]:
    async with env.module("admin") as c:
        r = await c.get(URL, params={"tenant_id": tid})
    assert r.status_code == 200, r.text
    return {c["id"]: c for c in r.json()["checks"]}


async def test_no_wifi_and_no_doors_time_are_missing(env: Env) -> None:
    await make_tenant(env.db, "alpha", HOST, status="draft")
    checks = await _checks(env)
    wifi, doors = checks["tenants.wifi"], checks["tenants.doors"]
    assert wifi["ready"] is False and wifi["text"] == "The Wi-Fi has no name and password"
    assert wifi["fix"] == {
        "href": "/admin/event#venue",
        "label": "Add the Wi-Fi",
        "right": "tenants.venue_info.write",
    }
    assert doors["ready"] is False and doors["text"] == "The doors' time is not set"
    assert doors["fix"]["right"] == "tenants.event.write"


async def test_a_network_without_a_password_is_not_enough(env: Env) -> None:
    await make_tenant(env.db, "alpha", HOST, status="draft")
    async with env.db.tenant("alpha") as conn:
        open_net = [{"ssid": "guest", "password": None, "note": None, "visibility": "public"}]
        await conn.execute("INSERT INTO venue_info (wifi) VALUES ($1)", json.dumps(open_net))
    assert (await _checks(env))["tenants.wifi"]["ready"] is False


async def test_wifi_and_doors_set_are_ready(env: Env) -> None:
    await make_tenant(env.db, "alpha", HOST, status="draft")
    async with env.db.tenant("alpha") as conn:
        net = [{"ssid": "players", "password": "s3cret", "note": None, "visibility": "attendees"}]
        await conn.execute("INSERT INTO venue_info (wifi) VALUES ($1)", json.dumps(net))
    async with env.db.platform() as conn:
        await conn.execute("UPDATE tenants SET starts_at = now() + interval '1 day'")
    checks = await _checks(env)
    assert checks["tenants.wifi"]["ready"] and checks["tenants.doors"]["ready"]
    assert "s3cret" not in json.dumps(checks)


async def test_only_admin_and_known_events(env: Env) -> None:
    await make_tenant(env.db, "alpha", HOST)
    async with env.module("screen") as c:
        r = await c.get(URL, params={"tenant_id": "alpha"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "service_forbidden"
    async with env.module("admin") as c:
        assert (await c.get(URL, params={"tenant_id": "gone"})).status_code == 404
