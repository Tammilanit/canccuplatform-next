"""The world `/finals`' tests share (#1722): a fake mini tourney behind the bot's real client,
connected through the Finals tab's API with its `/finals` switch (the setting `finals_command`) on,
and the real command run against the fake Discord as a person sees it."""

from __future__ import annotations

from typing import Any

import pytest
from conftest import Env
from crew import World, buttons, click, make_world, slash
from fakes import FakeSettings
from finals_fake import ADDRESS, KEY, LINK, FakeApp

__all__ = ["app", "world"]  # the fixtures, for the tests that import them

FLAG = "finals.enabled"
LABEL = "Open The Finals Tourney"
SEASON = {
    "id": "1",
    "name": "Winter Cup",
    "state": "register",
    "mode": "individual",
    "format": "nine",
    "registered": 5,
    "capacity": 27,
    "champion": None,
}
LEAD = ("u_lead", "bot.settings.write")
SWITCH = "/api/bot/finals/discord"
NONE: dict[str, list[str]] = {"parse": []}


@pytest.fixture
async def app(env: Env) -> FakeApp:
    fake = FakeApp(status=dict(SEASON))
    env.deps.finals = fake.client()
    env.deps.settings = FakeSettings()
    async with env.client() as c:
        headers = env.rights.sign_in(*LEAD)
        r = await c.put(
            "/api/bot/finals/connection", json={"address": ADDRESS, "key": KEY}, headers=headers
        )
        assert r.status_code == 200, r.text
        r = await c.put(SWITCH, json={"command": True}, headers=headers)
        assert r.status_code == 200, r.text
    fake.seen.clear()
    return fake


@pytest.fixture
def world(env: Env, app: FakeApp) -> World:
    return make_world(env, {FLAG: True})


def member(data: dict[str, Any], **changes: Any) -> dict[str, Any]:
    """The interaction as another member: `nick`, `username`, `global_name`, `roles`."""
    m = data["member"]
    user = {**m["user"], **{k: v for k, v in changes.items() if k in ("username", "global_name")}}
    rest = {k: v for k, v in changes.items() if k in ("nick", "roles")}
    return {**data, "member": {**m, **rest, "user": user}}


def calls(app: FakeApp, method: str) -> list[str]:
    return [r.url.path for r in app.seen if r.method == method]


def said(world: World) -> dict[str, Any]:
    """A new private message the step answered with at once (Discord's type 4)."""
    answer = world.answers[-1]
    assert answer["type"] == 4 and answer["data"]["flags"] == 64
    data: dict[str, Any] = answer["data"]
    return data


def assert_link(world: World) -> None:
    shown = world.shown
    link = shown["components"][-1]["components"][-1]
    assert (link["label"], link["style"], link["url"]) == (LABEL, 5, LINK)
    assert LINK not in world.text and "http" not in world.text
    assert shown["allowed_mentions"] == NONE and shown["flags"] == 64


async def finals(world: World, **who: Any) -> list[str]:
    data = slash("finals")
    await world.run(member(data, **who) if who else data)
    assert world.answers[0] == {"type": 5, "data": {"flags": 64}}
    return list(buttons(world.shown)) if world.shown.get("components") else []


async def press(world: World, label: str, **who: Any) -> None:
    data = click(buttons(world.shown)[label]["custom_id"])
    await world.run(member(data, **who) if who else data)
