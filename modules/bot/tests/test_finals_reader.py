"""The Finals reader and the internal read (contracts/finals.md, The reader; contracts/bot.md,
Finals): each piece of news told once, also across a restart; nothing old from a newly connected
app; one reader per event; the last state kept 10 minutes while the app is down; nothing
private in the read or the events."""

from __future__ import annotations

import json
from datetime import timedelta
from typing import Any

import pytest
from conftest import NOW, Env
from finals_build import stage
from finals_fake import ADDRESS, KEY, FakeApp
from test_presence_paths import screen

from lanstage_bot import finals_reader
from lanstage_bot.finals_reader import read

PATH = "/api/bot/finals/connection"


class Clock:
    def __init__(self) -> None:
        self.now = NOW

    def __call__(self) -> Any:
        return self.now


@pytest.fixture
def clock(env: Env) -> Clock:
    found = Clock()
    env.deps.now = found
    return found


@pytest.fixture
async def app(env: Env, clock: Clock) -> FakeApp:
    fake = FakeApp(answer=None)
    env.deps.finals = fake.client()
    async with env.client() as c:
        lead = env.rights.sign_in("u_lead", "bot.settings.write")
        r = await c.put(PATH, json={"address": ADDRESS, "key": KEY}, headers=lead)
    assert r.status_code == 200, r.text
    return fake


def told(env: Env) -> list[str]:
    return [e["type"].removeprefix("bot.finals.") for e in env.events("ev-a")]


async def internal(env: Env, module: str = "screen") -> Any:
    async with env.client("bot:8080") as c:
        r = await c.get("/internal/bot/finals?tenant_id=ev-a", headers=screen(module))
    return r


async def test_a_season_from_sign_up_to_champions_tells_each_news_once(
    env: Env, app: FakeApp
) -> None:
    await read(env.deps, "ev-a")  # connected before the season: nothing to tell
    for name in ("signup", "start", "live3"):
        app.answer = stage(name)
        await read(env.deps, "ev-a")
    env.deps.finals = app.client()  # a restart: a new client, the same database
    for name in ("live5", "done", "done"):
        app.answer = stage(name)
        await read(env.deps, "ev-a")
    news = told(env)
    assert news[:3] == ["signup_opened", "teams_drawn", "round_started"]
    assert news.count("round_started") == 4 and news.count("match_decided") == 8
    assert news.count("final_known") == 1 and news[-1] == "champions"
    assert len(news) == len(set(json.dumps(e["data"]) for e in env.events("ev-a")))
    [champions] = [e["data"] for e in env.events("ev-a") if e["type"].endswith("champions")]
    assert champions["champions"]["name"] == "Team 7"
    assert "VEGAS" not in json.dumps(env.events("ev-a"))


async def test_a_new_connection_tells_nothing_old(env: Env, app: FakeApp) -> None:
    app.answer = stage("live5")
    await env.sql("ev-a", "DELETE FROM bot_finals_state")
    await read(env.deps, "ev-a")
    assert told(env) == []
    app.answer = stage("done")
    await read(env.deps, "ev-a")
    assert told(env) == ["match_decided"] * 3 + ["champions"]  # the final's three games


# #1724: the champions' time is 3 minutes by default, so 2 minutes after the end is news, 4 is not.
@pytest.mark.parametrize(
    ("minutes", "news"), [(2, ["champions"]), (4, []), (60 * 24 * 400, [])]
)
async def test_old_champions_are_news_only_within_their_time(
    env: Env, app: FakeApp, clock: Clock, minutes: int, news: list[str]
) -> None:
    app.answer = stage("done")  # finished 2026-12-29 10:18:05
    clock.now = NOW.replace(year=2026, month=12, day=29, hour=10, minute=18) + timedelta(
        minutes=minutes
    )
    await env.sql("ev-a", "DELETE FROM bot_finals_state")
    await read(env.deps, "ev-a")
    assert told(env) == news


async def test_one_reader_per_event_and_its_pace(env: Env, app: FakeApp) -> None:
    await env.platform_sql("UPDATE bot_finals_routes SET due_at = $1", NOW)
    assert await finals_reader.claim(env.deps) == ["ev-a"]
    assert await finals_reader.claim(env.deps) == []  # claimed: another copy waits
    app.answer = stage("signup")
    await read(env.deps, "ev-a")
    [due] = await env.fetch(None, "SELECT due_at FROM bot_finals_routes")
    assert due["due_at"] - NOW == timedelta(seconds=30)
    app.answer = stage("done")
    await read(env.deps, "ev-a")
    [due] = await env.fetch(None, "SELECT due_at FROM bot_finals_routes")
    assert due["due_at"] - NOW == timedelta(minutes=5)


async def test_down_keeps_the_last_state_ten_minutes(env: Env, app: FakeApp, clock: Clock) -> None:
    app.answer = stage("live3")
    await read(env.deps, "ev-a")
    app.down = True
    clock.now = NOW + timedelta(minutes=1)
    await read(env.deps, "ev-a")
    r = await internal(env)
    assert r.json()["finals"]["season"]["name"] == "Winter Cup"
    assert r.json()["finals"]["answering"] is False
    async with env.client() as c:
        tab = await c.get(PATH, headers=env.rights.sign_in("u_lead", "bot.settings.write"))
    assert tab.json()["failing_since"] == "2026-11-27T10:01:00Z"
    clock.now = NOW + timedelta(minutes=11)
    app.down, app.nonsense = False, True
    await read(env.deps, "ev-a")
    assert (await internal(env)).json() == {"finals": None}
    app.nonsense = False
    await read(env.deps, "ev-a")
    assert (await internal(env)).json()["finals"]["answering"] is True


@pytest.mark.parametrize(("away", "late"), [(29, False), (30, True)])
async def test_the_news_after_half_an_hour_away_is_told_late(
    env: Env, app: FakeApp, clock: Clock, away: int, late: bool
) -> None:
    app.answer = stage("live3")
    await read(env.deps, "ev-a")
    before = len(env.events("ev-a"))
    app.down = True
    clock.now = NOW + timedelta(minutes=1)
    await read(env.deps, "ev-a")
    app.down, app.answer = False, stage("live5")  # results entered while it was away
    clock.now = NOW + timedelta(minutes=1 + away)
    await read(env.deps, "ev-a")
    back = env.events("ev-a")[before:]
    assert back and all(e["data"].get("late", False) is late for e in back)
    posts = await env.fetch("ev-a", "SELECT body FROM bot_finals_posts")
    assert posts and all("late" not in json.loads(p["body"]) for p in posts)  # Discord: as ever
    app.answer = stage("done")
    clock.now += timedelta(seconds=30)
    await read(env.deps, "ev-a")
    assert all("late" not in e["data"] for e in env.events("ev-a")[before + len(back) :])


@pytest.mark.parametrize("how", ["drip", "huge"])
async def test_an_app_that_never_finishes_its_answer_holds_no_other_event(
    env: Env, app: FakeApp, clock: Clock, how: str
) -> None:
    app.answer = stage("live3")
    await read(env.deps, "ev-a")
    async with env.client("b.example.test") as c:
        lead = env.rights.sign_in("u_lead", "bot.settings.write")
        r = await c.put(
            PATH, json={"address": "https://other.example.org", "key": KEY}, headers=lead
        )
    assert r.status_code == 200, r.text
    app.stuck["finals.example.org"] = how
    clock.now = NOW + timedelta(minutes=1)
    await env.platform_sql(
        "UPDATE bot_finals_routes"
        " SET due_at = $1::timestamptz - (tenant_id = 'ev-a')::int * interval '1 s'",
        clock.now,
    )  # ev-a first in the tick
    app.answer = stage("live5")
    await finals_reader.tick(env.deps)
    [a] = await env.fetch("ev-a", "SELECT failing_since, failure FROM bot_finals_state")
    assert (a["failing_since"], a["failure"]) == (clock.now, "unreachable")
    [b] = await env.fetch("ev-b", "SELECT answered_at FROM bot_finals_state")
    assert b["answered_at"] == clock.now  # read in the same tick, after the stuck one
    clock.now = NOW + timedelta(minutes=12)
    await env.platform_sql("UPDATE bot_finals_routes SET due_at = $1", clock.now)
    await finals_reader.tick(env.deps)
    assert (await internal(env)).json() == {"finals": None}


async def test_a_round_that_is_not_a_number_is_nonsense(
    env: Env, app: FakeApp, clock: Clock
) -> None:
    app.answer = stage("live3")
    await read(env.deps, "ev-a")
    app.answer = {**stage("live3"), "rounds": {"x": {}}}
    clock.now = NOW + timedelta(minutes=1)
    await read(env.deps, "ev-a")
    assert (await internal(env)).json()["finals"]["answering"] is False
    clock.now = NOW + timedelta(minutes=12)
    await read(env.deps, "ev-a")
    assert (await internal(env)).json() == {"finals": None}


async def test_a_read_in_flight_while_a_new_app_is_saved_writes_nothing(
    env: Env, app: FakeApp
) -> None:
    app.answer = stage("live5")
    await read(env.deps, "ev-a")
    already = told(env)
    real, raced = env.deps.finals.read, list[str]()

    async def racing(address: str, key: str, also: str | None = None) -> Any:
        answer = await real(address, key, also)
        if not raced:  # the old app has answered; a new one is saved before the read is kept
            raced.append(address)
            app.answer = stage("live5")
            async with env.client() as c:
                lead = env.rights.sign_in("u_lead", "bot.settings.write")
                r = await c.put(
                    PATH, json={"address": "https://other.example.org", "key": KEY}, headers=lead
                )
            assert r.status_code == 200, r.text
        return answer

    app.answer = stage("done")
    env.deps.finals.read = racing
    await read(env.deps, "ev-a")
    assert told(env) == already  # nothing old of the new app, nor the old app's under it
    [row] = await env.fetch("ev-a", "SELECT view FROM bot_finals_state")
    assert json.loads(row["view"])["season"]["state"] == "active"  # the new app's first read


async def test_being_played_follows_the_last_activity(env: Env, app: FakeApp, clock: Clock) -> None:
    app.answer = stage("live5")
    await read(env.deps, "ev-a")  # results appeared since the read without a season
    assert (await internal(env)).json()["finals"]["last_activity_at"] == "2026-11-27T10:00:00Z"
    clock.now = NOW + timedelta(minutes=1)
    await read(env.deps, "ev-a")  # nothing changed
    assert (await internal(env)).json()["finals"]["last_activity_at"] == "2026-11-27T10:00:00Z"
    app.answer = stage("live5")
    app.answer["matches"][-1]["lobbyId"] = "VEGAS-5555"
    clock.now = NOW + timedelta(minutes=2)
    await read(env.deps, "ev-a")
    found = (await internal(env)).json()["finals"]
    assert found["being_played"] is True
    assert found["last_activity_at"] == "2026-11-27T10:02:00Z"
    clock.now = NOW + timedelta(minutes=63)
    assert (await internal(env)).json()["finals"]["being_played"] is False


async def test_a_new_key_at_the_same_address_is_no_activity(
    env: Env, app: FakeApp, clock: Clock
) -> None:
    app.answer = stage("live5")
    await read(env.deps, "ev-a")
    clock.now = NOW + timedelta(minutes=1)
    app.key = "finals-key-2"  # the app's key replaced, nothing played meanwhile
    async with env.client() as c:
        lead = env.rights.sign_in("u_lead", "bot.settings.write")
        r = await c.put(PATH, json={"address": ADDRESS, "key": app.key}, headers=lead)
    assert r.status_code == 200, r.text
    clock.now = NOW + timedelta(minutes=2)
    await read(env.deps, "ev-a")
    assert (await internal(env)).json()["finals"]["last_activity_at"] == "2026-11-27T10:00:00Z"
    app.answer["matches"][-1]["lobbyId"] = "VEGAS-5555"
    clock.now = NOW + timedelta(minutes=3)
    await read(env.deps, "ev-a")  # play under the new key still counts
    assert (await internal(env)).json()["finals"]["last_activity_at"] == "2026-11-27T10:03:00Z"


async def test_the_internal_read_holds_nothing_private(env: Env, app: FakeApp) -> None:
    app.answer = stage("signup")
    await read(env.deps, "ev-a")
    app.answer = stage("live5")
    await read(env.deps, "ev-a")
    r = await internal(env, "moments")
    text = r.text.lower()
    for private in ("vegas-4417", "lobby", "lumikko", "varis", "http", "discord", KEY):
        assert private not in text, private
    rounds = r.json()["finals"]["rounds"]
    assert rounds[2]["matches"][0]["targets"][0] == {"place": 1, "round": 4, "slot": 1}
    assert (await internal(env, "games")).status_code == 403


async def test_finals_off_is_off_everywhere(env: Env, app: FakeApp) -> None:
    app.answer = stage("live3")
    await read(env.deps, "ev-a")
    env.contexts["ev-a"]["flags"] = {"finals.enabled": False}
    assert (await internal(env)).json() == {"finals": None}
    before = len(app.seen)
    await read(env.deps, "ev-a")
    assert len(app.seen) == before  # not read while off
