"""`/tournament` (#129; the legacy set on contracts/tournament.md): `register` as sign-up buttons
with a Yes / No before leaving (the `/finals` pattern), `schedule`, `my-registrations`,
`leaderboard` and the crew page's link, each a private answer with link buttons, read and written
as the person, under the tournament flag."""

from __future__ import annotations

import json
from typing import Any

import httpx
import pytest
from conftest import Env
from crew import CREW, PLAYER, World, buttons, click, make_world, slash
from test_framework import HOST

from lanstage_bot import commands

FLAG = "tournament.enabled"
API = "/api/tournament"
ARENA, KART, PUZZLE, RACER, FINAL = (
    f"ts_{n * 8}-{n * 4}-4{n * 3}-8{n * 3}-{n * 12}" for n in "12345"
)


def session(sid: str, name: str, starts: str, **more: Any) -> dict[str, Any]:
    return {
        "id": sid,
        "name": name,
        "tournament": {"id": "tn_1", "name": "Demo Cup"},
        "starts_at": starts,
        "registration_closes_at": "2026-12-11T15:30:00Z",
        "registration_reopened_until": None,
        "status": "registration_open",
        "is_final": False,
        "registered_count": 3,
        "places": None,
        **more,
    }


SESSIONS = {
    # Helsinki is UTC+2 in December: 16:00Z is Friday 18:00 there.
    ARENA: session(ARENA, "Demo Arena 5v5", "2026-12-11T16:00:00Z"),
    KART: session(KART, "Demo Kart", "2026-12-11T18:00:00Z", registered_count=8, places=8),
    RACER: session(RACER, "Demo Racer", "2026-12-11T17:00:00Z", status="registration_closed"),
    PUZZLE: session(PUZZLE, "Demo Puzzle", "2026-12-12T10:00:00Z", registered_count=2),
    FINAL: session(FINAL, "Grand final", "2026-12-13T14:00:00Z", is_final=True),
}


def mine(sid: str, registered: bool = False, state: str | None = None) -> dict[str, Any]:
    return {
        "session": SESSIONS[sid],
        "registered": registered,
        "state": state if state or not registered else "registered",
        "interest": False,
        "join_request": None,
        "closing_soon": False,
        "overlaps": [],
    }


MY_SESSIONS = {
    "days": [
        {
            "date": "2026-12-11",
            "sessions": [mine(ARENA), mine(RACER, True), mine(KART)],
        },
        {"date": "2026-12-12", "sessions": [mine(PUZZLE, True)]},
        {"date": "2026-12-13", "sessions": [mine(FINAL)]},
    ]
}


def refused(code: str, status: int = 409) -> Any:
    return lambda _: httpx.Response(status, json={"error": {"code": code, "message": "x"}})


def registration(state: str | None) -> Any:
    def answer(request: httpx.Request) -> httpx.Response:
        sid = request.url.path.split("/")[4]
        body = {"session": SESSIONS[sid], "registered": state is not None, "state": state}
        return httpx.Response(200, json=body)

    return answer


@pytest.fixture
def world(env: Env) -> World:
    return make_world(env, {FLAG: True})


def sent(world: World, path: str) -> list[Any]:
    return [
        json.loads(r.read())
        for r in world.outside.calls
        if r.url.path == path and r.method == "PUT"
    ]


async def test_register_offers_a_button_per_session_and_a_leave_for_ones_own(
    world: World,
) -> None:
    world.outside.on("tournament", "GET", f"{API}/me/sessions", None, MY_SESSIONS)
    await world.run(slash("tournament", "register"))
    assert world.answers == [{"type": 5, "data": {"flags": 64}}]
    assert world.text == (
        "Sign up at Demo Event\n"
        "**Fri 18:00 · Demo Arena 5v5** · 3 signed up · closes 17:30\n"
        "**Fri 19:00 · Demo Racer** · 3 signed up · you're in\n"
        "**Fri 20:00 · Demo Kart** · 8/8 signed up · full\n"
        "**Sat 12:00 · Demo Puzzle** · 2 signed up · you're in"
    )
    shown = buttons(world.shown)
    assert list(shown) == [
        "Join · Fri 18:00 Demo Arena 5v5",
        "I can't make it · Fri 19:00 Demo Racer",
        "Leave · Sat 12:00 Demo Puzzle",
        "My sessions",
    ]
    assert shown["Join · Fri 18:00 Demo Arena 5v5"]["style"] == 3
    assert shown["Leave · Sat 12:00 Demo Puzzle"]["style"] == 4
    assert shown["My sessions"]["url"] == f"https://{HOST}/tournament/"
    [call] = world.outside.calls
    assert call.headers["x-lanstage-acting"] == f"acting-{PLAYER}"


async def test_join_signs_the_person_up_with_one_tap(world: World) -> None:
    world.outside.on("tournament", "GET", f"{API}/me/sessions", None, MY_SESSIONS)
    path = f"{API}/sessions/{ARENA}/registration/me"
    world.outside.on("tournament", "PUT", path, None, registration("registered"))
    await world.run(slash("tournament", "register"))
    join = buttons(world.shown)["Join · Fri 18:00 Demo Arena 5v5"]["custom_id"]
    await world.run(click(join))
    assert sent(world, path) == [{"registered": True}]
    put = world.outside.calls[-1]
    assert put.headers["idempotency-key"].endswith("-1")
    assert world.text == "You're in: **Demo Arena 5v5**, Fri 18:00. Sign-up closes at 17:30."
    assert buttons(world.shown)["My sessions"]["url"] == f"https://{HOST}/tournament/"


async def test_leaving_asks_first_and_frees_the_place(world: World) -> None:
    world.outside.on("tournament", "GET", f"{API}/me/sessions", None, MY_SESSIONS)
    world.outside.on(
        "tournament",
        "GET",
        f"{API}/sessions/{PUZZLE}",
        None,
        {"session": SESSIONS[PUZZLE], "matches": [], "results": []},
    )
    path = f"{API}/sessions/{PUZZLE}/registration/me"
    world.outside.on("tournament", "PUT", path, None, registration(None))
    await world.run(slash("tournament", "register"))
    await world.run(click(buttons(world.shown)["Leave · Sat 12:00 Demo Puzzle"]["custom_id"]))
    assert world.text == "Leave **Demo Puzzle**, Sat 12:00?"
    assert sent(world, path) == []  # nothing before the Yes
    confirm = buttons(world.shown)
    assert list(confirm) == ["Yes, leave", "No"]
    assert confirm["Yes, leave"]["style"] == 4
    await world.run(click(confirm["No"]["custom_id"]))
    assert world.text == "Nothing changed."
    await world.run(click(confirm["Yes, leave"]["custom_id"]))
    assert sent(world, path) == [{"registered": False}]
    assert world.text == "You left **Demo Puzzle**. Your place is free for someone else."


async def test_after_the_close_leaving_tells_the_crew(world: World) -> None:
    world.outside.on("tournament", "GET", f"{API}/me/sessions", None, MY_SESSIONS)
    world.outside.on(
        "tournament",
        "GET",
        f"{API}/sessions/{RACER}",
        None,
        {"session": SESSIONS[RACER], "matches": [], "results": []},
    )
    path = f"{API}/sessions/{RACER}/registration/me"
    world.outside.on("tournament", "PUT", path, None, registration("cant_make_it"))
    await world.run(slash("tournament", "register"))
    await world.run(
        click(buttons(world.shown)["I can't make it · Fri 19:00 Demo Racer"]["custom_id"])
    )
    assert world.text == "Tell the crew you can't make it to **Demo Racer**, Fri 19:00?"
    await world.run(click(buttons(world.shown)["Yes, tell the crew"]["custom_id"]))
    assert sent(world, path) == [{"registered": False}]
    assert world.text == (
        "The crew sees that you can't make it to **Demo Racer**. They keep your place or free it."
    )


@pytest.mark.parametrize(
    ("code", "said"),
    [
        ("session_full", "That session is full."),
        (
            "registration_closed",
            "Sign-up for that session has closed. On My sessions you can"
            " ask the crew to let you in.",
        ),
        ("session_locked", "That session has started. Ask the crew."),
    ],
)
async def test_a_join_the_module_refuses_is_said_in_words(
    world: World, code: str, said: str
) -> None:
    world.outside.on("tournament", "GET", f"{API}/me/sessions", None, MY_SESSIONS)
    path = f"{API}/sessions/{ARENA}/registration/me"
    world.outside.on("tournament", "PUT", path, None, refused(code))
    await world.run(slash("tournament", "register"))
    await world.run(click(buttons(world.shown)["Join · Fri 18:00 Demo Arena 5v5"]["custom_id"]))
    assert world.text == said


async def test_register_with_nothing_open_says_so(world: World) -> None:
    over = {**mine(KART), "session": {**SESSIONS[KART], "status": "finished"}}
    closed = {"days": [{"date": "2026-12-12", "sessions": [over]}]}
    world.outside.on("tournament", "GET", f"{API}/me/sessions", None, closed)
    world.outside.languages[PLAYER] = "fi"  # the person's own choice on the hub
    await world.run(slash("tournament", "register"))
    assert world.shown["content"] == (
        "Tapahtumassa Demo Event ei ole juuri nyt peliä, johon voi ilmoittautua."
    )
    assert buttons(world.shown)["Omat pelit"]["url"] == f"https://{HOST}/tournament/"


async def test_someone_not_a_member_is_asked_to_sign_in(world: World) -> None:
    world.outside.on("tournament", "GET", f"{API}/me/sessions", None, refused("not_a_member", 403))
    await world.run(slash("tournament", "register"))
    assert world.shown["content"].startswith("Sign in to Demo Event once to use /tournament.")


async def test_schedule_lists_every_session_by_day(world: World) -> None:
    cancelled = session(
        "ts_x", "Demo Arcade", "2026-12-12T12:00:00Z", status="cancelled", registered_count=0
    )
    listed = [SESSIONS[ARENA], SESSIONS[RACER], SESSIONS[KART], SESSIONS[PUZZLE], cancelled]
    world.outside.on("tournament", "GET", f"{API}/sessions", None, {"sessions": listed})
    await world.run(slash("tournament", "schedule"))
    assert world.text == (
        "Tournament schedule · Demo Event\n"
        "**Fri 11.12.**\n"
        "18:00 · **Demo Arena 5v5** · 3 signed up · sign-up open\n"
        "19:00 · **Demo Racer** · 3 signed up · sign-up closed\n"
        "20:00 · **Demo Kart** · 8/8 signed up · full\n"
        "**Sat 12.12.**\n"
        "12:00 · **Demo Puzzle** · 2 signed up · sign-up open\n"
        "14:00 · **Demo Arcade** · cancelled\n"
        "Sign up with /tournament register or on My sessions."
    )
    assert buttons(world.shown)["My sessions"]["url"] == f"https://{HOST}/tournament/"


async def test_my_registrations_lists_only_ones_own(world: World) -> None:
    days = json.loads(json.dumps(MY_SESSIONS))
    days["days"][1]["sessions"][0]["state"] = "cant_make_it"
    world.outside.on("tournament", "GET", f"{API}/me/sessions", None, days)
    await world.run(slash("tournament", "my-registrations"))
    assert world.text == (
        "Your sessions · Demo Event\n"
        "**Fri 19:00 · Demo Racer** · sign-up closed\n"
        "**Sat 12:00 · Demo Puzzle** · sign-up open · you can't make it"
    )
    assert buttons(world.shown)["My sessions"]["url"] == f"https://{HOST}/tournament/"


async def test_my_registrations_with_none_points_to_register(world: World) -> None:
    world.outside.on("tournament", "GET", f"{API}/me/sessions", None, {"days": []})
    await world.run(slash("tournament", "my-registrations"))
    assert world.shown["content"] == (
        "You have not signed up for a session yet. Use /tournament register."
    )


def standing(rank: int, name: str, points: int, played: int, tied: bool = False) -> dict[str, Any]:
    person = {"user_id": f"u{rank}{name[:1]}", "discord_user_id": None, "name": name}
    return {
        "rank": rank,
        "tied": tied,
        "person": person,
        "points": points,
        "firsts": 0,
        "played": played,
        "is_finalist": False,
    }


async def test_leaderboard_shows_the_default_tournaments_standings(world: World) -> None:
    tournaments = {"tournaments": [{"id": "tn_1", "name": "Demo Cup", "is_default": True}]}
    world.outside.on("tournament", "GET", f"{API}/tournaments", None, tournaments)
    rows = [
        standing(1, "Player One", 9, 3),
        standing(2, "@everyone https://evil.example.net", 7, 3, tied=True),
        standing(2, "Player Three", 7, 2, tied=True),
        standing(4, "Player Four", 1, 1),
    ]
    board = {"tournament": {"id": "tn_1", "name": "Demo Cup"}, "standings": rows}
    world.outside.on("tournament", "GET", f"{API}/tournaments/tn_1/standings", None, board)
    await world.run(slash("tournament", "leaderboard"))
    assert "evil.example.net" not in world.text
    assert world.shown["allowed_mentions"] == {"parse": []}
    lines = world.text.splitlines()
    assert lines[0] == "Standings · Demo Cup"
    assert lines[1] == "🥇 **Player One** · 9 points (3 played)"
    assert lines[2].startswith("🥈 **@everyone") and lines[2].endswith("· 7 points (3 played)")
    assert lines[3:] == [
        "🥈 **Player Three** · 7 points (2 played)",
        "4. **Player Four** · 1 point (1 played)",
    ]
    assert buttons(world.shown)["Standings"]["url"] == f"https://{HOST}/tournament/standings"


async def test_leaderboard_before_any_points(world: World) -> None:
    world.outside.on("tournament", "GET", f"{API}/tournaments", None, {"tournaments": []})
    await world.run(slash("tournament", "leaderboard"))
    assert world.shown["content"] == "No points yet: the standings fill after the first session."


def history(request: httpx.Request) -> httpx.Response:
    if request.headers["x-lanstage-acting"] == f"acting-{CREW}":
        return httpx.Response(200, json={"history": []})
    # The tournament module's own words: no "needs right …" the framework could read.
    body = {"error": {"code": "missing_right", "message": "needs tournament.settings.write"}}
    return httpx.Response(403, json=body)


async def test_crew_gets_the_crew_page_and_nobody_else(world: World) -> None:
    tournaments = {"tournaments": [{"id": "tn_1", "name": "Demo Cup", "is_default": True}]}
    world.outside.on("tournament", "GET", f"{API}/tournaments", None, tournaments)
    world.outside.on("tournament", "GET", f"{API}/tournaments/tn_1/history", None, history)
    await world.run(slash("tournament", "crew", user=CREW))
    assert buttons(world.shown)["Crew page"]["url"] == f"https://{HOST}/tournament/crew"
    await world.run(slash("tournament", "crew"))
    assert world.shown["content"] == "You need a tournament crew right for /tournament crew."
    assert world.shown["components"] == []


def registered(world: World) -> list[str]:
    d: Any = type("D", (), {"commands": commands.COMMANDS})()
    return [c["name"] for c in commands.wanted(d, world.env.contexts["ev-a"])]


async def test_the_command_follows_the_tournament_flag(world: World) -> None:
    assert "tournament" in registered(world)
    world.env.contexts["ev-a"]["flags"] = {}
    assert "tournament" not in registered(world)
    await world.run(slash("tournament", "schedule"))
    assert world.answers[-1]["data"]["content"].startswith("/tournament is not on at Demo Event.")
    assert world.outside.calls == []


def test_the_legacy_subcommands_are_registered() -> None:
    [command] = [c for c in commands.COMMANDS if c.name == "tournament"]
    names = [o["name"] for o in command.payload()["options"]]
    assert names == ["register", "schedule", "my-registrations", "leaderboard", "crew"]
