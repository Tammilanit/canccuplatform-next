"""The hub's Play tab at `/notify/play` (L1, D10, #948): the urgent "where to go", my matches with
my team and my room, my next sessions opening the tournament's My sessions, at phone and desktop
width alike (0032); a guest is asked to sign in, and a tournament that does not answer leaves a
page that says so."""

from __future__ import annotations

import html
import re
from pathlib import Path
from typing import Any

import httpx
from conftest import Env, speak

from lanstage_notify.language import TEXTS

HOST = "a.example.test"
SESSION = {
    "id": "ts_1",
    "name": "Demo Game 5v5",
    "starts_at": "2026-11-21T17:00:00Z",
    "status": "registration_closed",
}
MATCH: dict[str, Any] = {
    "session": SESSION,
    "match": {"id": "ts_1-m1", "label": "Demo Game", "round": 1, "state": "called"},
    "team": {"name": "Team 2", "mates": [{"name": "Player 4"}]},
    "room": {"name": "Team 2"},
    "opponents": [{"name": "Team 1"}],
    "urgent": True,
}
SUMMARY: dict[str, Any] = {
    "next": {"session": SESSION},
    "where_to_go": {
        "session_id": "ts_1",
        "session_name": "Demo Game 5v5",
        "match_label": "Demo Game",
        "team": "Team 2",
        "room": "Team 2",
    },
    "registered_count": 1,
    "open_count": 2,
    "closing_soon_count": 1,
}
LATER = {
    **SESSION,
    "id": "ts_2",
    "name": "Demo Arena Heat",
    "starts_at": "2026-11-21T19:00:00Z",
    "status": "registration_open",
}
DAYS = [
    {
        "date": "2026-11-21",
        "sessions": [
            {"session": SESSION, "registered": True, "state": "registered", "closing_soon": False},
            {"session": LATER, "registered": False, "state": None, "closing_soon": True},
        ],
    }
]


async def play(env: Env, user: str | None = None, host: str = HOST) -> httpx.Response:
    headers = env.rights.sign_in(user) if user else {}
    async with env.client(host) as c:
        return await c.get("/play", headers=headers)


def text_of(r: httpx.Response) -> str:
    return html.unescape(r.text)


def member(**over: Any) -> dict[str, Any]:
    return {"state": "ok", "summary": SUMMARY, "matches": [MATCH], "days": DAYS, **over}


async def test_a_guest_is_asked_to_sign_in_and_may_still_see_the_sessions(env: Env) -> None:
    r = await play(env)
    text = text_of(r)
    assert r.status_code == 200
    assert "lanstage-surface--hub" in text and "<h1>Play</h1>" in text
    assert '<form method="post" action="/admin/sign-in">' in text
    assert 'name="next" value="/notify/play"' in text
    assert 'href="/tournament/"' in text
    assert r.headers["cache-control"] == "no-store"


async def test_where_to_go_comes_first_then_my_team_and_room_then_my_sessions(env: Env) -> None:
    env.hub.play = member()
    r = await play(env, "u_a")
    text = text_of(r)
    urgent = text.index("Go to Team 2 now")
    assert 'role="alert"' in text[: urgent + 200]
    assert "You play for Team 2 · Demo Game · Demo Game 5v5" in text
    matches = text.index("My matches")
    assert urgent < matches < text.index("My next sessions")
    assert "With Player 4" in text and "Against Team 1" in text and "Room: Team 2" in text
    assert "Called" in text
    # The sessions open the tournament's My sessions; one I am in, one I am not.
    assert "Demo Game 5v5" in text and "19:00" in text and "Demo Arena Heat" in text
    assert "Sign-up closes soon" in text
    assert text.count('href="/tournament/"') >= 2
    assert env.hub.asked_play == [(HOST, "lanstage_session=u_a")]


async def test_play_starts_with_its_own_content_under_the_menu_not_the_poster(env: Env) -> None:
    # The menu names the event already: the poster again pushed the urgent card half a phone
    # screen down (PR #1565).
    env.hub.play = member()
    bare = '<div class="lanstage-front lanstage-front--bare"><div class="lanstage-front__card'
    for user in (None, "u_a"):
        text = text_of(await play(env, user))
        assert "lanstage-poster" not in text and bare in text


async def test_nothing_yet_says_so_and_points_to_the_sessions(env: Env) -> None:
    env.hub.play = member(
        summary={**SUMMARY, "where_to_go": None, "next": None, "registered_count": 0},
        matches=[],
        days=[],
    )
    text = text_of(await play(env, "u_a"))
    assert 'role="alert"' not in text
    assert "No matches yet" in text
    assert "You are in no session yet" in text
    assert 'href="/tournament/"' in text


async def test_a_member_of_another_event_and_a_tournament_down_each_get_their_page(
    env: Env,
) -> None:
    env.hub.play = {"state": "not_a_member"}
    text = text_of(await play(env, "u_a"))
    assert "Join the event first" in text
    env.hub.play = {"state": "down"}
    r = await play(env, "u_a")
    assert r.status_code == 200 and "Couldn't load your matches" in text_of(r)


async def test_now_leads_to_play_while_the_tournament_is_on(env: Env) -> None:
    # Play is in the menu (More on a phone), Now's page as every other (#1555, #1557).
    async with env.client(HOST) as c:
        text = text_of(await c.get("/"))
    assert 'href="/notify/play" data-hub="play"' in text


async def test_only_sessions_with_sign_up_open_are_listed_as_open(env: Env) -> None:
    closed = {**LATER, "id": "ts_3", "name": "Demo Running Heat", "status": "running"}
    days = [
        {
            "date": "2026-11-21",
            "sessions": [
                *DAYS[0]["sessions"],
                {"session": closed, "registered": False, "state": None, "closing_soon": False},
            ],
        }
    ]
    env.hub.play = member(days=days)
    text = text_of(await play(env, "u_a"))
    assert "Sign-up open · 1" in text and "Demo Running Heat" not in text


async def test_a_match_on_without_a_room_says_it_is_on(env: Env) -> None:
    go = {**SUMMARY["where_to_go"], "team": None, "room": None}
    env.hub.play = member(summary={**SUMMARY, "where_to_go": go})
    text = text_of(await play(env, "u_a"))
    assert "Your match is on now" in text and "your room" not in text


async def test_at_desktop_width_my_matches_and_my_sessions_sit_side_by_side(env: Env) -> None:
    # Sheet 26 (the step 7 plan): at 1280 px the sections stand in two columns, the main one
    # first; under 1100 px they stack as the phone's card (sheet 21).
    env.hub.play = member()
    text = text_of(await play(env, "u_a"))
    cols = text.index('<div class="lanstage-play__cols">')
    assert cols < text.index("My matches") < text.index("My next sessions")
    assert text.index("Go to Team 2 now") < cols
    css = (Path(__file__).parents[1] / "src/lanstage_notify/static/notify.css").read_text()
    wide = css[css.index("@media (min-width: 1100px)") :]
    assert ".lanstage-front:has(.lanstage-play)" in wide and ".lanstage-play__cols" in wide


async def test_a_match_card_links_the_sessions_instructions_only_when_set(env: Env) -> None:
    # D23 A (#1065): the session's optional instructions page, opened in a new tab.
    link = "https://demo.example/how-to-join?game=demo&v=1"
    linked = {**MATCH, "session": {**SESSION, "instructions_url": link}}
    env.hub.play = member(matches=[linked])
    r = await play(env, "u_a")
    assert (
        '<a href="https://demo.example/how-to-join?game=demo&amp;v=1" target="_blank"'
        ' rel="noopener noreferrer"' in r.text
    )
    assert "How to play" in text_of(r)
    env.hub.play = member()
    assert "How to play" not in text_of(await play(env, "u_a"))


async def test_a_card_before_the_teams_says_lobby_open_not_teams_made(env: Env) -> None:
    # #1253: the lobby alone makes a card; "waiting" names teams only once there is a team.
    waiting = {**MATCH["match"], "state": "waiting"}
    lobby: dict[str, Any] = {
        **MATCH,
        "match": waiting,
        "team": None,
        "room": {"name": "Lobby"},
        "opponents": [],
    }
    env.hub.play = member(matches=[{**lobby, "urgent": False}])
    text = text_of(await play(env, "u_a"))
    assert "Lobby open" in text and "Teams made" not in text
    env.hub.play = member(matches=[{**MATCH, "match": waiting, "urgent": False}])
    assert "Teams made" in text_of(await play(env, "u_a"))


async def test_play_speaks_the_events_language(env: Env) -> None:
    # #1607: the last attendee page with its English in code; Finnish times as 19.00.
    speak(env, "ev-a", "fi")
    env.hub.play = member()
    r = await play(env, "u_a")
    text = text_of(r)
    assert r.text.startswith('<!doctype html><html lang="fi">')
    assert "<h1>Pelaa</h1>" in text and "Siirry nyt: Team 2" in text
    assert "Puhekanava: Team 2" in text and "Vastassa Team 1" in text
    assert "Omat ottelut" in text and "Seuraavat pelisi" in text and "19.00" in text
    for key, value in TEXTS.texts["en"].items():
        if key.startswith("play.") and "{" not in value:
            assert re.search(rf"\b{re.escape(value)}\b", text) is None, key
    env.hub.play = {"state": "signed_out"}
    guest = text_of(await play(env))
    assert "Kirjaudu Discordilla" in guest and "Jatka Discordilla" in guest


# #1657: each spot the platform names, as its parts come (contracts/tournament.md, the spot's
# parts), with the matches module's English label beside them, and how Play words it in Finnish.
# fmt: off
ROWS: list[tuple[str, str, str | int | None, int | None, str, str]] = [
    ("Heat", "heat", None, None, "Erä", "Heat"),
    ("Round 1 · Match 2", "single", 1, 2, "Kierros 1 · Ottelu 2", "Round 1 · Match 2"),
    ("Round 2 · Match 1", "single", "semi-final", 1, "Välierä · Ottelu 1", "Semi-final · Match 1"),
    ("Final", "single", "final", None, "Finaali", "Final"),
    ("Third place", "third", "final", None, "Pronssiottelu", "Third place"),
    ("Round 2", "upper", "semi-final", 1, "Yläkaavion välierä · Ottelu 1", "Upper semi-final · Match 1"),  # noqa: E501
    ("Round 1", "upper", 1, None, "Yläkaavion kierros 1", "Upper round 1"),
    ("Round 3", "upper", "final", None, "Yläkaavion finaali", "Upper final"),
    ("Round 2 · Match 2", "lower", 2, 2, "Alakaavion kierros 2 · Ottelu 2", "Lower round 2 · Match 2"),  # noqa: E501
    ("Round 4", "lower", "final", None, "Alakaavion finaali", "Lower final"),
    ("Grand final", "final", "final", None, "Suurfinaali", "Grand final"),
    ("Second final", "final", "second", None, "Uusintafinaali", "Second final"),
]
# fmt: on
SPOTS: list[tuple[dict[str, Any], str, str]] = [
    ({"label": label, "round_side": side, "round_place": place, "match_number": n}, fi, en)
    for label, side, place, n, fi, en in ROWS
]


def spotted(spot: dict[str, Any]) -> dict[str, Any]:
    """A member's Play with one match at `spot`, urgent, and nothing else named by the platform."""
    parts = {"round_side": None, "round_place": None, "match_number": None, **spot}
    go = {**SUMMARY["where_to_go"], "match_label": spot["label"], **parts}
    go.pop("label")
    match = {**MATCH, "match": {**MATCH["match"], **parts}}
    return member(summary={**SUMMARY, "where_to_go": go}, matches=[match], days=[])


def english_names(text: str) -> list[str]:
    """Every English match name of the platform (Notify's own English words) found in `text`."""
    found: list[str] = []
    names = {k: v for k, v in TEXTS.texts["en"].items() if k.startswith("match.")}
    assert len(names) == 13, "a name the platform makes is missing from the check"
    for value in names.values():
        pattern = r"\b" + re.escape(value).replace(re.escape("{n}"), r"\d+") + r"\b"
        found += re.findall(pattern, text)
    return found


async def test_a_finnish_play_names_every_platform_match_in_finnish(env: Env) -> None:
    speak(env, "ev-a", "fi")
    for spot, finnish, _ in SPOTS:
        env.hub.play = spotted(spot)
        text = text_of(await play(env, "u_a"))
        assert f"<h3>{finnish}<span" in text, finnish
        assert f"Pelaat joukkueessa Team 2 · {finnish} · Demo Game 5v5" in text, finnish
        assert english_names(text) == [], (finnish, english_names(text))
        assert str(spot["label"]) not in text, finnish


async def test_an_english_play_names_the_match_from_its_parts_too(env: Env) -> None:
    for spot, _, english in SPOTS:
        env.hub.play = spotted(spot)
        text = text_of(await play(env, "u_a"))
        assert f"<h3>{english}<span" in text
        assert f"You play for Team 2 · {english} · Demo Game 5v5" in text


async def test_a_match_without_parts_keeps_its_label_as_it_stands(env: Env) -> None:
    # A name the platform cannot word (a run's format it does not know) stays as it came.
    speak(env, "ev-a", "fi")
    env.hub.play = spotted({"label": "Showmatch"})
    text = text_of(await play(env, "u_a"))
    assert "<h3>Showmatch<span" in text and "Team 2 · Showmatch · Demo Game 5v5" in text
