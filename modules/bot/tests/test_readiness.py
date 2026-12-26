"""Admin's readiness read (contracts/bot.md, Admin's readiness read; #1599): the bot is in the
event's Discord and can post where it is bound."""

from __future__ import annotations

import json
from typing import Any

import httpx
from conftest import SHARED_ID, Env
from lanstage_kit import ServiceIdentity

from lanstage_bot.guild import check_key

KEY = b"k" * 32
READY = {"status": "ready", "error_code": None, "since": "2026-11-27T10:00:00Z"}
GUILD = "100000000000000009"


async def checks(env: Env, who: str = "admin") -> Any:
    transport = httpx.ASGITransport(app=env.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://bot:8080") as c:
        r = await c.get(
            "/internal/bot/readiness",
            params={"tenant_id": "ev-a"},
            headers=ServiceIdentity(who, KEY).headers("bot"),
        )
    if who != "admin":
        return r
    assert r.status_code == 200, r.text
    return {c["id"]: c for c in r.json()["checks"]}


async def _bound(env: Env) -> None:
    await env.deps.board.publish(SHARED_ID, READY, {"id": "100000000000000004", "name": "Bot"})
    await env.sql(
        "ev-a",
        "INSERT INTO bot_bindings (guild_id, guild_name, application_id) VALUES ($1, 'G', $2)",
        GUILD,
        SHARED_ID,
    )


def _kept(*rows: dict[str, Any]) -> str:
    feature = {"feature": "food", "flag": None, "state": "ok", "rows": list(rows)}
    return json.dumps({"checked_at": "2026-12-25T10:00:00Z", "gaps": 0, "features": [feature]})


def _row(ok: bool, fix: str | None = None, need: str = "permission") -> dict[str, Any]:
    return {"need": need, "where": {}, "ok": ok, "missing": [], "fix": fix, "fix_action": None}


async def test_a_bot_on_no_server_is_missing(env: Env) -> None:
    found = await checks(env)
    discord = found["bot.discord"]
    assert discord["ready"] is False and discord["severity"] == "serious"
    assert discord["text"] == "The bot is not in your Discord"
    assert discord["fix"] == {
        "href": "/bot/",
        "label": "Connect the bot",
        "right": "admin.rights.write",
    }
    assert "bot.channels" not in found  # posting is moot before the bot is there


async def test_channels_the_bot_cannot_post_in_are_missing(env: Env) -> None:
    await _bound(env)
    fix = "Give the bot “Send messages” in #food."
    await env.deps.keys.put(check_key("ev-a", GUILD), _kept(_row(True), _row(False, fix)), 60_000)
    found = await checks(env)
    assert found["bot.discord"]["ready"] is True
    channels = found["bot.channels"]
    assert channels["ready"] is False and channels["text"] == "The bot can't post in one channel"
    assert channels["why"] == fix
    assert channels["fix"]["href"] == "/bot/check"


async def test_a_setup_never_checked_says_so(env: Env) -> None:
    await _bound(env)
    channels = (await checks(env))["bot.channels"]
    assert channels["ready"] is False and channels["fix"]["label"] == "Run the check"


async def test_a_clean_check_is_ready(env: Env) -> None:
    await _bound(env)
    await env.deps.keys.put(check_key("ev-a", GUILD), _kept(_row(True), _row(True)), 60_000)
    found = await checks(env)
    assert found["bot.discord"]["ready"] and found["bot.channels"]["ready"]


async def test_only_admin_may_read_it(env: Env) -> None:
    r = await checks(env, who="screen")
    assert (r.status_code, r.json()["error"]["code"]) == (403, "service_forbidden")
