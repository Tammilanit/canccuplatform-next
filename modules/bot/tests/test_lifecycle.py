"""The tenants module's events (contracts/bot.md, Archived events; Deleted events and users):
a deleted event leaves nothing behind, a deleted user leaves no name, an archived event's
commands are removed and a flags change re-registers them."""

from __future__ import annotations

import asyncio
from dataclasses import replace
from typing import Any

import pytest
from conftest import SHARED_ID, Env
from lanstage_kit import Event, new_id
from lanstage_kit.testing import tenant_event
from test_guild import bound, slow_discord
from test_look import HOST, Outside, look

from lanstage_bot.lifecycle import on_platform, on_tenant
from lanstage_bot.router import Directory


def platform_event(type: str, **data: str) -> Event:
    return Event(new_id(), type, 1, "2026-11-27T10:00:00Z", "tenants", dict(data))


async def own(env: Env, tenant: str) -> str:
    app = env.discord.add_application("Own Bot")
    token = env.deps.secrets.seal(app.token, f"bot:token:{tenant}:{app.id}")
    await env.sql(
        tenant,
        "INSERT INTO bot_connections (mode, application_id, bot_token, updated_by, revision)"
        " VALUES ('own', $1, $2, 'u_gone', 1)",
        app.id,
        token,
    )
    await env.platform_sql("INSERT INTO bot_application_routes VALUES ($1, $2)", app.id, tenant)
    return app.id


async def test_a_deleted_event_leaves_no_row_route_or_secret(env: Env) -> None:
    guild = await bound(env, "ev-a")
    await own(env, "ev-b")
    await bound(
        env,
        "ev-b",
        app_id=(await env.fetch(None, "SELECT application_id FROM bot_application_routes"))[0][0],
    )
    await env.sql(
        "ev-a",
        "INSERT INTO bot_purposes (purpose, target_id, updated_at)"
        " VALUES ('crew', '100000000000000777', now())",
    )
    # How an earlier binding ended, which the Discord page shows, goes with the event too.
    await env.keys.put("bot:ended:ev-a", '{"reason": "bot_removed"}', 60_000)
    # So do its top games' last places (#1108).
    await env.keys.hash_write("bot:places:ev-a", {"*": "1", "900": "1:2"}, [], 60_000)
    # So do its alerts' living messages (contracts/bot.md, Alerts in Discord: Kept).
    await env.sql(
        "ev-a",
        "INSERT INTO bot_alert_posts (incident_id, view, updated_at) VALUES ('i1', '{}', now())",
    )
    await on_platform(env.deps, platform_event("tenants.tenant.deleted", tenant_id="ev-a"))
    await on_platform(env.deps, platform_event("tenants.tenant.deleted", tenant_id="ev-b"))
    assert await env.keys.get("bot:ended:ev-a") is None
    assert await env.keys.hash_read("bot:places:ev-a") == {}
    for tenant in ("ev-a", "ev-b"):
        assert await env.fetch(tenant, "SELECT 1 FROM bot_bindings") == []
        assert await env.fetch(tenant, "SELECT 1 FROM bot_connections") == []
        assert await env.fetch(tenant, "SELECT 1 FROM bot_purposes") == []
        assert await env.fetch(tenant, "SELECT 1 FROM bot_alert_posts") == []
        assert env.events(tenant) == []
    assert await env.fetch(None, "SELECT 1 FROM bot_guild_routes") == []
    assert await env.fetch(None, "SELECT 1 FROM bot_application_routes") == []
    assert SHARED_ID not in guild.bots  # the shared bot left the deleted event's guild


async def finals(env: Env, tenant: str) -> None:
    await env.sql(
        tenant,
        "INSERT INTO bot_finals_connections (address, tested_at)"
        " VALUES ('https://finals.example.org', now())",
    )
    await env.sql(tenant, "INSERT INTO bot_finals_state (view) VALUES ('{\"teams\": []}')")
    await env.sql(tenant, "INSERT INTO bot_finals_told (news_key, told_at) VALUES ('k', now())")
    await env.platform_sql("INSERT INTO bot_finals_routes VALUES ($1, now())", tenant)


async def test_a_deleted_event_leaves_no_finals_row_and_another_keeps_its_own(env: Env) -> None:
    await finals(env, "ev-a")
    await finals(env, "ev-b")
    await on_platform(env.deps, platform_event("tenants.tenant.deleted", tenant_id="ev-a"))
    for table in ("bot_finals_connections", "bot_finals_state", "bot_finals_told"):
        assert await env.fetch("ev-a", f"SELECT 1 FROM {table}") == [], table
        assert len(await env.fetch("ev-b", f"SELECT 1 FROM {table}")) == 1, table
    routes = await env.fetch(None, "SELECT tenant_id FROM bot_finals_routes")
    assert [r["tenant_id"] for r in routes] == ["ev-b"]


async def test_the_legacy_import_table_is_gone(env: Env) -> None:
    """Nothing is migrated (ADR 0033): 010 drops the legacy import's table."""
    [found] = await env.fetch(None, "SELECT to_regclass('bot_legacy') AS t")
    assert found["t"] is None


async def test_a_deleted_user_is_dropped_from_bound_by_and_updated_by(env: Env) -> None:
    app_id = await own(env, "ev-a")
    await bound(env, "ev-b")
    await env.sql("ev-b", "UPDATE bot_bindings SET bound_by = 'u_gone'")
    await on_platform(env.deps, platform_event("tenants.user.deleted", user_id="u_gone"))
    [row] = await env.fetch("ev-a", "SELECT updated_by, application_id FROM bot_connections")
    assert tuple(row) == (None, app_id)
    [row] = await env.fetch("ev-b", "SELECT bound_by FROM bot_bindings")
    assert row["bound_by"] is None


async def test_an_archived_event_keeps_its_binding_but_loses_its_commands(env: Env) -> None:
    guild = await bound(env)
    env.contexts["ev-a"]["status"] = "archived"
    event = tenant_event("ev-a", "tenants.status.changed", {"from": "live", "to": "archived"})
    await on_tenant(env.deps, Directory(env.deps), event)
    assert guild.commands[SHARED_ID] == []
    [row] = await env.fetch("ev-a", "SELECT commands_status FROM bot_bindings")
    assert row["commands_status"] == "removed"


async def test_a_flags_change_registers_the_commands_again(env: Env) -> None:
    guild = await bound(env)
    env.contexts["ev-a"]["flags_version"] = 4
    await on_tenant(env.deps, Directory(env.deps), tenant_event("ev-a", "tenants.flags.changed"))
    assert guild.commands[SHARED_ID] == []
    [row] = await env.fetch(
        "ev-a", "SELECT commands_status, commands_flags_version FROM bot_bindings"
    )
    assert tuple(row) == ("registered", 4)


async def test_every_container_hears_a_flags_change_and_one_writes_the_commands(env: Env) -> None:
    """Tenants events reach every container: the Discord side runs once per event."""
    guild = await bound(env)
    env.contexts["ev-a"]["flags_version"] = 4
    slow_discord(env)
    event = tenant_event("ev-a", "tenants.flags.changed")
    await asyncio.gather(*(on_tenant(env.deps, Directory(env.deps), event) for _ in range(3)))
    path = f"/applications/{SHARED_ID}/guilds/{guild.id}/commands"
    assert sum(1 for r in env.discord.requests if r.method == "PUT" and r.path == path) == 1


async def test_every_container_hears_a_deletion_and_one_leaves_the_guild(env: Env) -> None:
    guild = await bound(env)
    slow_discord(env)
    event = platform_event("tenants.tenant.deleted", tenant_id="ev-a")
    await asyncio.gather(*(on_platform(env.deps, event) for _ in range(3)))
    left = [r for r in env.discord.requests if r.method == "DELETE" and guild.id in r.path]
    assert len(left) == 1
    assert await env.fetch("ev-a", "SELECT 1 FROM bot_bindings") == []


async def test_a_renamed_event_renames_the_bot_once(env: Env) -> None:
    guild = await bound(env)
    slow_discord(env)
    env.contexts["ev-a"]["primary_hostname"] = HOST
    d = replace(env.deps, look=look(Outside()))
    event = tenant_event("ev-a", "tenants.tenant.changed", {"changed": ["name"]})
    await asyncio.gather(*(on_tenant(d, Directory(d), event) for _ in range(3)))
    renames = [r for r in env.discord.requests if r.method == "PATCH" and guild.id in r.path]
    assert len(renames) == 1


async def test_a_handler_that_fails_after_the_claim_is_run_again_by_the_retry(env: Env) -> None:
    """The bus retries a failing handler: the claim of a failed run must not stop that retry."""
    guild = await bound(env)
    env.contexts["ev-a"]["flags_version"] = 4
    event = tenant_event("ev-a", "tenants.flags.changed")
    real = env.deps.tenants.by_id
    calls = 0

    async def flaky(tenant: str) -> Any:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise ConnectionError("tenants is away")
        return await real(tenant)

    d = replace(env.deps, tenants=env.deps.tenants)
    d.tenants.by_id = flaky
    with pytest.raises(ConnectionError):
        await on_tenant(d, Directory(d), event)
    await on_tenant(d, Directory(d), event)
    path = f"/applications/{SHARED_ID}/guilds/{guild.id}/commands"
    assert sum(1 for r in env.discord.requests if r.method == "PUT" and r.path == path) == 1
