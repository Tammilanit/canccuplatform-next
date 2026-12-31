"""The event's Finals connection (contracts/bot.md, Finals): tested before every save, the key
sealed and never shown, the stored key never sent to a new address, the address guard, the
rights of the bot's settings, audited without the key."""

from __future__ import annotations

import json
from typing import Any

import pytest
from conftest import Env
from finals_build import stage
from finals_fake import ADDRESS, KEY, FakeApp

from lanstage_bot.providers import bearer

PATH = "/api/bot/finals/connection"


@pytest.fixture
def app(env: Env) -> FakeApp:
    fake = FakeApp()
    env.deps.finals = fake.client()
    return fake


def organiser(env: Env) -> dict[str, str]:
    return env.rights.sign_in("u_lead", "bot.settings.write")


async def test_connect_saves_after_the_test_and_never_shows_the_key(env: Env, app: FakeApp) -> None:
    async with env.client() as c:
        r = await c.put(PATH, json={"address": ADDRESS + "/", "key": KEY}, headers=organiser(env))
        read = await c.get(PATH, headers=organiser(env))
    assert r.status_code == 200, r.text
    assert read.json() | {} == r.json()
    body = r.json()
    assert body["connected"] and body["address"] == ADDRESS and body["key_set"]
    assert KEY not in r.text
    assert await bearer(env.deps, "ev-a", "finals") == KEY
    # The test, then the first read, so the tab shows the season at once.
    assert [q.url.path for q in app.seen] == [
        "/api/provider/status",
        "/api/seasons",
        "/api/seasons/1",
        "/api/seasons",
        "/api/seasons/1",
    ]
    [seen] = await env.fetch("ev-a", "SELECT view FROM bot_finals_state")
    assert json.loads(seen["view"])["season"]["name"] == "Winter Cup"
    assert env.events("ev-a") == []  # a first read tells nothing old
    assert {q.headers["host"] for q in app.seen} == {"finals.example.org"}
    assert {q.url.host for q in app.seen} == {"1.1.1.1"}  # the checked address
    [entry] = env.audit.entries
    assert entry["action"] == "bot.finals.connection.set" and KEY not in json.dumps(entry)
    assert await env.fetch(None, "SELECT tenant_id FROM bot_finals_routes") != []


@pytest.mark.parametrize(
    ("change", "test"),
    [
        ({"key": "wrong"}, {"step": "auth", "code": "unauthorized"}),
        ({"down": True}, {"step": "connect", "code": "unreachable"}),
        ({"nonsense": True}, {"step": "answer", "code": "nonsense"}),
        ({"stuck": {"finals.example.org": "drip"}}, {"step": "connect", "code": "unreachable"}),
        ({"stuck": {"finals.example.org": "huge"}}, {"step": "answer", "code": "unreachable"}),
        (
            {"answer": {**stage("signup"), "rounds": {"x": {}}}},
            {"step": "answer", "code": "nonsense"},
        ),
        ({"addresses": {"finals.example.org": []}}, {"step": "resolve", "code": "unreachable"}),
        (
            {"addresses": {"finals.example.org": ["1.1.1.1", "10.0.0.5"]}},
            {"step": "resolve", "code": "blocked"},
        ),
    ],
)
async def test_a_failed_test_saves_nothing_and_says_which_step(
    env: Env, app: FakeApp, change: dict[str, Any], test: dict[str, str]
) -> None:
    key = change.pop("key", KEY)
    for name, value in change.items():
        setattr(app, name, value)
    async with env.client() as c:
        r = await c.put(PATH, json={"address": ADDRESS, "key": key}, headers=organiser(env))
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "finals_test_failed"
    assert r.json()["error"]["test"] == test
    assert key not in r.text
    assert await env.fetch("ev-a", "SELECT 1 FROM bot_finals_connections") == []
    assert await bearer(env.deps, "ev-a", "finals") is None


@pytest.mark.parametrize(
    "address",
    [
        "http://finals.example.org",
        "https://finals.example.org:8443",
        "https://a@b.org",
        "https://finals.example.org/path",
        "ftp://x.org",
        "",
        None,
    ],
)
async def test_only_an_https_origin(env: Env, app: FakeApp, address: object) -> None:
    async with env.client() as c:
        r = await c.put(PATH, json={"address": address, "key": KEY}, headers=organiser(env))
    assert r.status_code == 400
    assert app.seen == []


async def test_the_platforms_own_hostname_is_refused(env: Env, app: FakeApp) -> None:
    async with env.client() as c:
        r = await c.put(
            PATH, json={"address": "https://a.example.test", "key": KEY}, headers=organiser(env)
        )
    assert r.json()["error"]["test"] == {"step": "resolve", "code": "blocked"}
    assert app.seen == []


async def test_the_stored_key_never_goes_to_a_new_address(env: Env, app: FakeApp) -> None:
    async with env.client() as c:
        await c.put(PATH, json={"address": ADDRESS, "key": KEY}, headers=organiser(env))
        app.seen.clear()
        moved = await c.put(
            PATH, json={"address": "https://other.example.org"}, headers=organiser(env)
        )
        same = await c.put(
            PATH,
            json={"address": ADDRESS, "public_address": "https://cup.example.org"},
            headers=organiser(env),
        )
    assert (moved.status_code, moved.json()["error"]["code"]) == (422, "key_required")
    assert {q.headers["host"] for q in app.seen} == {"finals.example.org"}
    assert same.status_code == 200 and same.json()["public_address"] == "https://cup.example.org"


async def test_a_new_address_forgets_the_old_apps_state(env: Env, app: FakeApp) -> None:
    async with env.client() as c:
        await c.put(PATH, json={"address": ADDRESS, "key": KEY}, headers=organiser(env))
        await env.sql("ev-a", "INSERT INTO bot_finals_told (news_key, told_at) VALUES ('x', now())")
        await c.put(
            PATH, json={"address": "https://other.example.org", "key": KEY}, headers=organiser(env)
        )
    assert await env.fetch("ev-a", "SELECT 1 FROM bot_finals_told WHERE news_key = 'x'") == []


async def test_rights_are_the_bot_settings_and_clearing_removes_all(env: Env, app: FakeApp) -> None:
    async with env.client() as c:
        crew = await c.put(PATH, json={"address": ADDRESS, "key": KEY}, headers=env.reader())
        lead = await c.put(PATH, json={"address": ADDRESS, "key": KEY}, headers=organiser(env))
        organiser_right = env.rights.sign_in("u_org", "admin.settings.write")
        cleared = await c.delete(PATH, headers=organiser_right)
        after = await c.get(PATH, headers=organiser(env))
    assert (crew.status_code, lead.status_code, cleared.status_code) == (403, 200, 204)
    assert after.json() == {"connected": False}
    assert await bearer(env.deps, "ev-a", "finals") is None
    assert await env.fetch(None, "SELECT 1 FROM bot_finals_routes") == []
    assert [e["action"] for e in env.audit.entries][-1] == "bot.finals.connection.cleared"


async def test_tests_are_limited(env: Env, app: FakeApp) -> None:
    app.key = "other"
    async with env.client() as c:
        codes = [
            (
                await c.put(PATH, json={"address": ADDRESS, "key": KEY}, headers=organiser(env))
            ).status_code
            for _ in range(11)
        ]
    assert codes == [422] * 10 + [429]
