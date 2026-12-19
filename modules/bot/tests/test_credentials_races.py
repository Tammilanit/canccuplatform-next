"""The connection's writes against each other and against a bind (#888): every writer locks the
connection row, made first when the event never had one, so the later of two racing writes is
`version_conflict` and a bind cannot slip in under an application change. Also the stored
key_version, and the query's revision as ASCII digits only."""

from __future__ import annotations

import asyncio
from datetime import timedelta
from typing import Any

from lanstage_kit import KitError, SecretBox, tenant_scope
from lanstage_kit.rights import Session
from lanstage_kit.testing.discord import FakeApplication
from conftest import NOW, SHARED_ID, Env
from test_clone import clone
from test_credentials import code, own_body, put
from test_lifecycle import own

from lanstage_bot import credentials
from lanstage_bot.bind import _bind

GUILD = {"id": "100000000000000077", "name": "G"}
ORG = Session("u_org", "u_org", frozenset(), NOW + timedelta(1))
ALL = ["mode", "application_id", "bot_token", "client_secret"]


def want(app: FakeApplication, revision: int = 0) -> dict[str, Any]:
    return credentials.parse(own_body(app, revision))


async def blocked(task: asyncio.Task[Any]) -> bool:
    await asyncio.sleep(0.3)
    return not task.done()


async def test_the_later_of_two_racing_first_writes_is_a_conflict(env: Env) -> None:
    first = env.discord.add_application("First Bot")
    second = env.discord.add_application("Second Bot")
    async with env.db.tenant("ev-a") as conn:
        await credentials._store_own(env.deps, conn, "ev-a", ORG, want(first), ALL)
        racing = asyncio.create_task(put(env, own_body(second)))
        assert await blocked(racing)
    assert code(await racing) == (409, "version_conflict")
    [row] = await env.fetch("ev-a", "SELECT application_id, revision FROM bot_connections")
    assert (row["application_id"], row["revision"]) == (first.id, 1)


async def test_a_bind_racing_a_first_write_sees_the_connection_change(env: Env) -> None:
    app = env.discord.add_application("Own Bot")
    started = {"tenant": "ev-a", "user": "u_org", "application_id": SHARED_ID, "revision": 0}
    async with env.db.tenant("ev-a") as conn:
        await credentials._store_own(env.deps, conn, "ev-a", ORG, want(app), ALL)
        racing = asyncio.create_task(_bind(env.deps, "ev-a", started, GUILD))
        assert await blocked(racing)
    assert await racing == "connection_changed"
    assert await env.fetch("ev-a", "SELECT 1 FROM bot_bindings") == []


async def test_a_bind_after_the_check_keeps_the_application(env: Env) -> None:
    app = env.discord.add_application("Own Bot")
    with tenant_scope("ev-a"):
        changed = await credentials._check_own(env.deps, "ev-a", want(app))
    await env.sql(
        "ev-a",
        "INSERT INTO bot_bindings (guild_id, guild_name, application_id) VALUES ($1, 'G', $2)",
        GUILD["id"],
        SHARED_ID,
    )
    try:
        async with env.db.tenant("ev-a") as conn:
            await credentials._store_own(env.deps, conn, "ev-a", ORG, want(app), changed)
    except KitError as refused:
        assert (refused.status, refused.code) == (409, "guild_bound")
    else:
        raise AssertionError("the application changed under a bound guild")
    assert await env.fetch("ev-a", "SELECT 1 FROM bot_connections WHERE mode = 'own'") == []


async def test_a_rotation_keeps_the_older_key_version_of_the_two(env: Env) -> None:
    keys = {1: b"s" * 32, 2: b"t" * 32}
    env.deps.secrets = SecretBox(keys, 1)
    app = env.discord.add_application("Own Bot")
    await put(env, own_body(app))
    env.deps.secrets = SecretBox(keys, 2)
    app.client_secret = "rotated-secret-value-1"
    body = {"mode": "own", "application_id": app.id, "client_secret": app.client_secret}
    assert (await put(env, {**body, "revision": 1})).status_code == 200
    [row] = await env.fetch("ev-a", "SELECT key_version FROM bot_connections")
    assert row["key_version"] == 1  # the token is still sealed under key 1
    full = own_body(app, revision=2)
    assert (await put(env, full)).status_code == 200
    [row] = await env.fetch("ev-a", "SELECT key_version FROM bot_connections")
    assert row["key_version"] == 2


async def test_a_revision_of_other_digits_than_ascii_is_400(env: Env) -> None:
    async with env.client() as c:
        r = await c.delete("/api/bot/connection?revision=%C2%B2", headers=env.admin())
    assert code(r) == (400, "invalid_request")


async def test_a_clone_racing_a_first_write_is_already_connected(env: Env) -> None:
    env.series.admin_of = {"ev-a", "ev-b"}
    env.contexts["ev-b"]["status"] = "archived"
    await own(env, "ev-b")
    mine = env.discord.add_application("Target Bot")
    async with env.db.tenant("ev-a") as conn:
        await credentials._store_own(env.deps, conn, "ev-a", ORG, want(mine), ALL)
        racing = asyncio.create_task(clone(env))
        assert await blocked(racing)
    assert code(await racing) == (409, "already_connected")
    [row] = await env.fetch("ev-a", "SELECT application_id FROM bot_connections")
    assert row["application_id"] == mine.id


async def test_a_clone_body_that_is_not_an_object_is_400(env: Env) -> None:
    env.series.admin_of = {"ev-a", "ev-b"}
    bodies: list[Any] = [5, [{}], True]
    for body in bodies:
        async with env.client() as c:
            r = await c.post("/api/bot/clone", json=body, headers=env.admin())
        assert code(r) == (400, "invalid_request")
