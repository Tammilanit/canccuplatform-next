"""A mini tourney played step by step for the posts, the crew's messages and the corrected
result: seasons after any number of games (`played`), an undo as the app makes it, and a bound
guild with the `finals` and `alerts` channels and the `/finals` switch."""

from __future__ import annotations

import copy
from dataclasses import dataclass
from typing import Any

from conftest import NOW, Env
from fakes import FakeSettings
from finals_build import built
from finals_fake import ADDRESS, KEY, FakeApp
from test_guild import bound

from lanstage_bot import finals_calls_send, finals_posts, finals_reader

PATH = "/api/bot/finals/connection"


def played(fmt: str, games: int, **season: Any) -> dict[str, Any]:
    """`fmt`'s season after its first `games` results, as the app answers it: the open round's
    matches pending, no later round made yet; all of them: finished with its champion."""
    raw = built(fmt)
    every = raw["matches"]
    if games < len(every):
        open_round = every[games]["round"]
        pending = [
            {**m, "result": None, "status": "pending"}
            for m in every[games:]
            if m["round"] == open_round
        ]
        raw["matches"] = every[:games] + pending
        raw["season"] |= {"state": "active", "finished_at": None}
        raw["champion"] = None
    raw["season"] |= season
    return raw


def signup(count: int, capacity_teams: int = 8, **season: Any) -> dict[str, Any]:
    """An individual season in sign-up with `count` players signed up."""
    raw = built("eight")
    raw["season"] |= {"state": "register", "mode": "individual", "started_at": None}
    raw["season"] |= {"finished_at": None} | season
    raw["teams"], raw["matches"], raw["champion"] = [], [], None
    raw["capacity"] = capacity_teams
    raw["individuals"] = {"count": count, "leftOut": []}
    return raw


def match(raw: dict[str, Any], match_id: int) -> dict[str, Any]:
    found: dict[str, Any] = next(m for m in raw["matches"] if m["id"] == match_id)
    return found


def changed(raw: dict[str, Any], match_id: int, **fields: Any) -> dict[str, Any]:
    out = copy.deepcopy(raw)
    match(out, match_id).update(fields)
    return out


@dataclass
class World:
    env: Env
    app: FakeApp
    finals: str
    alerts: str
    settings: FakeSettings

    async def step(self, answer: dict[str, Any] | None = None) -> None:
        """One read of the app, and the posts and match messages that are due sent, as the
        reader's tick does."""
        if answer is not None:
            self.app.answer = answer
        players = await finals_reader.read(self.env.deps, "ev-a")
        await finals_posts.send(self.env.deps, "ev-a")
        await finals_calls_send.send(self.env.deps, "ev-a", players)

    def posts(self) -> list[dict[str, Any]]:
        return self.env.discord.messages.get(self.finals, [])

    def crew(self) -> list[dict[str, Any]]:
        return self.env.discord.messages.get(self.alerts, [])

    def told(self) -> list[str]:
        return [e["type"].removeprefix("bot.finals.") for e in self.env.events("ev-a")]

    def data(self, kind: str) -> list[dict[str, Any]]:
        return [e["data"] for e in self.env.events("ev-a") if e["type"] == f"bot.finals.{kind}"]


async def world(env: Env, *, command: bool = True) -> World:
    """Connected to a fake app with no season yet, read once, the guild bound with both
    channels, and the `/finals` switch as given."""
    guild = await bound(env)
    finals = env.discord.add_channel(guild.id, "finals")
    alerts = env.discord.add_channel(guild.id, "crew-alerts")
    for purpose, channel in (("finals", finals), ("alerts", alerts)):
        await env.sql(
            "ev-a",
            "INSERT INTO bot_purposes (purpose, target_id, updated_at) VALUES ($1, $2, $3)",
            purpose,
            channel,
            NOW,
        )
    settings = FakeSettings({"finals_command": command})
    env.deps.settings = settings
    fake = FakeApp(answer=None)
    env.deps.finals = fake.client()
    async with env.client() as c:
        lead = env.rights.sign_in("u_lead", "bot.settings.write")
        r = await c.put(PATH, json={"address": ADDRESS, "key": KEY}, headers=lead)
    assert r.status_code == 200, r.text
    found = World(env, fake, finals, alerts, settings)
    await found.step()  # connected before the season: nothing to tell
    return found
