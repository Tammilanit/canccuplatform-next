"""The mini tourney's answer made into the platform's public view (contracts/finals.md, The
internal read): all eight formats, an unknown one, the app's times, and nothing private."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any

import pytest
from finals_build import SEASONS, built, stage

from lanstage_bot import finals_view
from lanstage_bot.finals_news import fresh_champions, news
from lanstage_bot.finals_view import Nonsense, app_time, view


def targets(v: dict[str, Any], round_: int, slot: int) -> list[Any]:
    [r] = [r for r in v["rounds"] if r["round"] == round_]
    return list(next(m["targets"] for m in r["matches"] if m["slot"] == slot))


def places(v: dict[str, Any]) -> dict[str, int]:
    return {p["team_id"]: p["place"] for p in v["places"]}


def test_the_apps_times_are_utc_without_a_zone() -> None:
    assert app_time("2026-12-29 10:17:48") == "2026-12-29T10:17:48Z"
    assert app_time(None) is None
    with pytest.raises(Nonsense):
        app_time("yesterday")


def test_a_recorded_season_from_sign_up_to_champions() -> None:
    signup = view(stage("signup"))
    assert signup["season"] | {} == {
        "id": "1",
        "name": "Winter Cup",
        "state": "register",
        "format": "eight",
        "known_format": True,
        "mode": "individual",
        "created_at": "2026-12-29T10:17:46Z",
        "started_at": None,
        "finished_at": None,
        "capacity": 24,
        "signed_up": 17,
    }
    assert signup["teams"] == [] and signup["live_round"] is None
    live = view(stage("live5"))
    assert live["live_round"] == 4 and live["season"]["signed_up"] == 24
    assert [r["name"] for r in live["rounds"]][-1] == "Final (Best of 3)"
    assert targets(live, 3, 1) == [
        {"place": 1, "round": 4, "slot": 1},
        {"place": 2, "round": 4, "slot": 1},
    ]
    done = view(stage("done"))
    assert done["champions"] == {
        "id": "7",
        "name": "Team 7",
        "players": ["Routa", "Karhu", "Majava"],
    }
    assert places(done) == {"7": 1, "1": 2, "3": 3, "8": 3}
    assert done["live_round"] is None


def test_nothing_private_reaches_the_view_or_the_news() -> None:
    raw = stage("live5")
    assert raw["matches"][-1]["lobbyId"] == "VEGAS-4417"
    out = json.dumps(
        [view(raw), news(view(raw)), view(stage("signup")), news(view(stage("signup")))]
    )
    for private in ("VEGAS-4417", "lobby", "Lumikko", "Varis", "leftOut", "http", "discord"):
        assert private.lower() not in out.lower(), private


@pytest.mark.parametrize("fmt", sorted(SEASONS))
def test_every_format_gives_its_places_and_targets(fmt: str) -> None:
    v = view(built(fmt, lobby="ABC-123"))
    assert v["season"]["known_format"] and v["champions"] is not None
    finalists = {t for m in v["rounds"][-1]["matches"] for t in m["teams"]}
    assert {t for t, p in places(v).items() if p <= 2} == finalists
    assert all(m["slot"] == 1 for m in v["rounds"][-1]["matches"])  # the final is one series
    for r in v["rounds"][:-1]:
        for m in r["matches"]:
            assert m["targets"], (fmt, r["round"], m["slot"])
            assert all(t["round"] > r["round"] for t in m["targets"])
    assert "ABC-123" not in json.dumps(v)


def test_targets_and_places_per_format() -> None:
    eight = view(built("eight"))
    assert targets(eight, 1, 2) == [
        {"place": 1, "round": 3, "slot": 1},
        {"place": "rest", "round": 2, "slot": None},
    ]
    twelve = view(built("twelve"))
    assert targets(twelve, 3, 1) == [
        {"place": 1, "round": 5, "slot": 1},
        {"place": 2, "round": 4, "slot": 1},
        {"place": 3, "round": 4, "slot": 1},
    ]
    assert places(twelve) == {"9": 1, "1": 2, "2": 3, "6": 3}
    four = view(built("four"))
    assert {m["slot"] for m in four["rounds"][1]["matches"]} == {1}  # the series is one slot
    assert places(four) == {"1": 1, "3": 2, "2": 3}
    assert places(view(built("fourqc"))) == {"4": 1, "2": 2, "1": 3, "3": 3}
    assert places(view(built("three"))) == {"3": 1, "1": 2}
    threeqc = view(built("threeqc"))
    assert targets(threeqc, 1, 1) == [
        {"place": 1, "round": 2, "slot": 1},
        {"place": 2, "round": 2, "slot": 1},
    ]


def test_an_unknown_format_is_plain_rounds() -> None:
    v = view(built("sixteen", rounds_of="eight"))
    assert not v["season"]["known_format"]
    assert [r["round"] for r in v["rounds"]] == [1, 2, 3, 4]
    assert all(m["targets"] == [] for r in v["rounds"] for m in r["matches"])
    assert places(v) == {"1": 1, "7": 2}


@pytest.mark.parametrize(
    "raw",
    [
        None,
        [],
        {"season": None},
        {"season": {"id": 1}},
        {**stage("done"), "teams": "x"},
        {**stage("done"), "season": {**stage("done")["season"], "state": "paused"}},
        {**stage("done"), "rounds": {"x": {}}},
    ],
)
def test_nonsense_is_refused(raw: object) -> None:
    with pytest.raises(Nonsense):
        view(raw)


def test_activity_marks_keep_no_lobby_code() -> None:
    raw = stage("live5")
    marks = finals_view.marks(raw, "key")
    assert set(marks) == {"1", "2", "3", "4", "5", "6"}
    assert "VEGAS" not in json.dumps(marks)
    raw["matches"][-1]["lobbyId"] = "VEGAS-9999"
    assert finals_view.active_changed(marks, finals_view.marks(raw, "key"))
    assert not finals_view.active_changed(marks, finals_view.marks(stage("live5"), "key"))


def test_news_in_the_order_a_season_goes() -> None:
    kinds = [kind for _, kind, _ in news(view(stage("done")))]
    assert kinds[0] == "teams_drawn" and kinds[-1] == "champions"
    assert kinds.index("final_known") > kinds.index("round_started")
    assert kinds.count("match_decided") == 8
    assert [k for _, k, _ in news(view(stage("signup")))] == ["signup_opened"]
    cancelled = stage("signup")
    cancelled["season"]["state"] = "cancelled"
    assert [k for _, k, _ in news(view(cancelled))] == ["cancelled"]


def test_champions_are_fresh_only_within_their_time() -> None:
    v = view(stage("done"))  # finished 10:18:05
    assert fresh_champions(v, datetime(2026, 12, 29, 10, 27, tzinfo=UTC), 10)
    assert not fresh_champions(v, datetime(2026, 12, 29, 10, 29, tzinfo=UTC), 10)


def test_left_out_is_a_count_once_the_season_has_started_and_disputes_stay_out() -> None:
    signing_up = stage("signup")  # the app names two left out during sign-up
    assert view(signing_up)["left_out"] is None
    started = stage("start")
    started["individuals"] = {"count": 0, "leftOut": ["Lumikko", "Varis"]}
    started["matches"][0] |= {"reportedBy": [1, 2], "disputed": True}
    v = view(started)
    assert v["left_out"] == 2
    text = json.dumps(v)
    assert "Lumikko" not in text and "disputed" not in text and "reported" not in text
    assert finals_view.disputes(started) == ["1"]
    decided = stage("live3")
    decided["matches"][0] |= {"reportedBy": [1, 2], "disputed": True}  # done: no dispute
    assert finals_view.disputes(decided) == []
