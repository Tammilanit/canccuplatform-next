"""The Discord page's Finals tab (#1721; drawings conn-1280 and conn-390): not connected, connected
and not answering; the changes only for the bot's settings right; the run-of-show line; never the
key."""

from __future__ import annotations

import html
import re
from datetime import timedelta
from typing import Any

import pytest
from conftest import NOW, Env
from finals_build import stage
from finals_fake import ADDRESS, KEY, FakeApp
from lanstage_kit.page_check import page_problems
from test_purposes import server

from lanstage_bot.finals_reader import read

LEAD = ("u_lead", "bot.connection.read", "bot.settings.write")


class Agenda:
    def __init__(self, items: list[dict[str, Any]] | None) -> None:
        self._items = items

    async def items(self, tenant: str) -> list[dict[str, Any]] | None:
        return self._items


@pytest.fixture
async def app(env: Env) -> FakeApp:
    await server(env)
    fake = FakeApp()
    env.deps.finals = fake.client()
    env.deps.agenda = Agenda([])
    return fake


async def page(env: Env, *rights: str) -> Any:
    async with env.client() as c:
        r = await c.get("/finals", headers=env.rights.sign_in(*(rights or LEAD)))
    assert r.status_code == 200, r.text
    assert page_problems(r.text) == []
    return r


async def connect(env: Env) -> None:
    async with env.client() as c:
        r = await c.put(
            "/api/bot/finals/connection",
            json={"address": ADDRESS, "key": KEY},
            headers=env.rights.sign_in(*LEAD),
        )
    assert r.status_code == 200


async def test_not_connected_says_what_finals_is(env: Env, app: FakeApp) -> None:
    r = await page(env)
    text = html.unescape(r.text)
    assert "Finals is the mini tourney" in text
    assert 'name="address"' in text and 'name="key"' in text and ">Test and save<" in text
    assert "On the screens" not in text and "Open the mini tourney" not in text
    assert 'aria-current="page"' in text.split("Finals</a>", 1)[0].rsplit("<a", 1)[1]


async def test_connected_shows_the_state_and_the_screens(env: Env, app: FakeApp) -> None:
    await connect(env)
    await read(env.deps, "ev-a")
    env.deps.agenda = Agenda(
        [
            {"title": "THE FINALS", "starts_at": "2026-11-27T20:00:00Z", "status": "scheduled"},
            {"title": "Finals warm-up", "starts_at": "2026-11-27T19:00:00Z", "status": "cancelled"},
        ]
    )
    text = html.unescape((await page(env)).text)
    assert "Connected · checked 10:00" in text
    assert "Winter Cup · sign-up open · 17 of 24" in text
    assert "Saved. Never shown again." in text and KEY not in text
    assert f'href="{ADDRESS}"' in text and "Open the mini tourney ↗" in text
    for words in ("Show Finals", "Sign-up open", "The teams", "A result", "The champions"):
        assert words in text
    # #1723: the cards' times; a new round has no card of its own any more.
    assert 'name="signup_minutes"' in text and 'name="teams_minutes"' in text
    assert "A new round" not in text and 'name="round_minutes"' not in text
    assert 'name="result_seconds"' in text and 'min="30" max="600"' in text
    # Any whole number of seconds, not only tens: the browser refuses 95 with step="10".
    assert re.search(r'name="result_seconds"[^>]*step="1"', text)
    assert 'value="90"' in text
    assert "In the run of show: THE FINALS, 20:00" in text
    assert "warm-up" not in text


async def test_no_finals_item_says_how_to_add_one(env: Env, app: FakeApp) -> None:
    await connect(env)
    text = html.unescape((await page(env)).text)
    assert "No run-of-show item counts as Finals. Add one with Finals in its title." in text
    assert "Connected · checked 10:00" in text  # the save's first read


async def test_not_answering_says_since_when(env: Env, app: FakeApp) -> None:
    await connect(env)
    app.answer = stage("live3")
    await read(env.deps, "ev-a")
    app.down = True
    env.deps.now = lambda: NOW + timedelta(minutes=3)
    await read(env.deps, "ev-a")
    text = html.unescape((await page(env)).text)
    assert "Not answering since 10:03" in text
    assert "The screens keep the last state 10 minutes" in text


async def test_an_app_without_the_players_read_says_it_needs_an_update(
    env: Env, app: FakeApp
) -> None:
    """#1733: the match messages need the app's players read; an app that answers 404 there
    sends nothing, and the tab says so in one line."""
    await connect(env)
    text = html.unescape((await page(env)).text)
    assert "needs an update" not in text
    await env.sql("ev-a", 'UPDATE bot_finals_state SET calls = \'{"players": "missing"}\'')
    text = html.unescape((await page(env)).text)
    assert "Match messages: the mini tourney app needs an update before players get theirs." in text


async def test_a_dev_stacks_shots_may_ask_for_the_down_state(
    env: Env, app: FakeApp, monkeypatch: pytest.MonkeyPatch
) -> None:
    await connect(env)
    async with env.client() as c:
        plain = await c.get("/finals?state=down", headers=env.rights.sign_in(*LEAD))
    env.deps.dev = True
    monkeypatch.setenv("LANSTAGE_BOT_FINALS_SHOT_STATES", "1")
    async with env.client() as c:
        shot = await c.get("/finals?state=down", headers=env.rights.sign_in(*LEAD))
    assert "Not answering" not in plain.text
    assert "Not answering since 09:56" in html.unescape(shot.text)
    async with env.client() as c:
        update = await c.get("/finals?state=update", headers=env.rights.sign_in(*LEAD))
    assert "the mini tourney app needs an update" in html.unescape(update.text)


async def test_without_the_settings_right_nothing_to_change(env: Env, app: FakeApp) -> None:
    await connect(env)
    text = html.unescape((await page(env, "u_crew", "bot.connection.read")).text)
    assert "data-bot-api" not in text.split("<main", 1)[1]
    assert ADDRESS in text and "Test and save" not in text


async def test_the_screens_settings_are_saved(env: Env, app: FakeApp) -> None:
    from fakes import FakeSettings

    env.deps.settings = FakeSettings()
    await connect(env)
    body = {
        "show": False,
        "signup_minutes": 20,
        "teams_minutes": 10,
        "result_seconds": 95,
        "champions_minutes": 60,
    }
    async with env.client() as c:
        ok = await c.put("/api/bot/finals/screens", json=body, headers=env.rights.sign_in(*LEAD))
        bad = await c.put(
            "/api/bot/finals/screens",
            json={**body, "teams_minutes": 61},
            headers=env.rights.sign_in(*LEAD),
        )
        short = await c.put(
            "/api/bot/finals/screens",
            json={**body, "result_seconds": 29},
            headers=env.rights.sign_in(*LEAD),
        )
        crew = await c.put("/api/bot/finals/screens", json=body, headers=env.reader())
    assert (ok.status_code, bad.status_code, short.status_code, crew.status_code) == (
        200,
        400,
        400,
        403,
    )
    assert ok.json()["show"] is False and ok.json()["result_seconds"] == 95
    assert env.deps.settings.values["finals_champions_minutes"] == 60
    assert env.deps.settings.values["finals_result_seconds"] == 95
    # Deprecated (#1723): nothing reads it, so a save without it keeps what is stored.
    assert "finals_round_minutes" not in env.deps.settings.values


async def test_the_cards_times_default_to_three_minutes_and_90_seconds(
    env: Env, app: FakeApp
) -> None:
    from lanstage_bot.finals_settings import screens

    got = await screens(env.deps, "ev-a")
    assert (got["signup_minutes"], got["teams_minutes"], got["result_seconds"]) == (3, 3, 90)
    # #1724: the champions' whole screen, 3 minutes.
    assert got["champions_minutes"] == 3


async def test_the_discord_switch_is_off_until_turned_on_and_says_one_bot_at_a_time(
    env: Env, app: FakeApp
) -> None:
    from fakes import FakeSettings

    env.deps.settings = FakeSettings()
    await connect(env)
    text = html.unescape((await page(env)).text)
    discord = text.split('class="bot-finals__discord"', 1)[1].split("</section>", 1)[0]
    assert "/finals and the channel posts" in discord and "One bot at a time" in discord
    assert 'name="command"' in discord and " checked" not in discord
    assert 'data-bot-api="/api/bot/finals/discord"' in discord
    async with env.client() as c:
        ok = await c.put(
            "/api/bot/finals/discord", json={"command": True}, headers=env.rights.sign_in(*LEAD)
        )
        bad = await c.put(
            "/api/bot/finals/discord", json={"command": "yes"}, headers=env.rights.sign_in(*LEAD)
        )
        crew = await c.put("/api/bot/finals/discord", json={"command": True}, headers=env.reader())
    assert (ok.status_code, bad.status_code, crew.status_code) == (200, 400, 403)
    assert ok.json() == {"command": True}
    assert env.deps.settings.values["finals_command"] is True
    text = html.unescape((await page(env)).text)
    assert 'name="command"' in text and 'aria-label="/finals here" checked' in text
