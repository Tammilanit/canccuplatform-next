"""A corrected result (contracts/finals.md, A corrected result): the app undoes its latest result,
the reader sees a match it told as decided open again (or decided otherwise), forgets what
followed from it, tells `bot.finals.result_undone`, and tells the corrected result, round and
champions as new; the champions post is edited, never posted twice."""

from __future__ import annotations

import copy
from typing import Any

import pytest
from conftest import Env
from finals_world import World, changed, match, played, world


@pytest.fixture
async def w(env: Env) -> World:
    return await world(env)


def redone_round_two(winner: int) -> dict[str, Any]:
    """Round 2's second match decided for `winner`, and the semifinal the app made again from it,
    under a new id."""
    out = changed(played("eight", 4), 4, result=[winner])
    semi = match(out, 5)
    semi["id"], semi["teams"] = 9, [1, 5, 2, winner]
    return out


def since(w: World, before: int) -> list[str]:
    return w.told()[before:]


async def test_undo_of_a_rounds_last_result_after_the_next_round_was_told(w: World) -> None:
    await w.step(played("eight", 3))
    await w.step(played("eight", 4))
    assert w.told()[-2:] == ["match_decided", "round_started"]
    count = len(w.told())
    await w.step(played("eight", 3))  # undone: match 4 open again, the semifinal gone
    assert since(w, count) == ["result_undone"]
    [undone] = w.data("result_undone")
    assert undone["round"] == {"round": 2, "name": "Round 2", "format": "quickcash"}
    assert undone["match"] == {"id": "4", "slot": 2, "game": 2, "teams": ["4", "7", "8"]}
    assert undone["season"]["id"] == "4"
    await w.step()
    assert since(w, count) == ["result_undone"]  # told once
    await w.step(redone_round_two(8))
    assert since(w, count) == ["result_undone", "match_decided", "round_started"]
    assert w.data("match_decided")[-1]["match"]["result"] == ["8"]
    semi = w.data("round_started")[-1]
    assert semi["round"]["round"] == 3 and semi["matches"][0]["teams"] == ["1", "5", "2", "8"]


async def test_undo_seen_in_the_same_read_as_the_new_result(w: World) -> None:
    await w.step(played("eight", 4))
    count = len(w.told())
    await w.step(redone_round_two(8))
    assert since(w, count) == ["result_undone", "match_decided", "round_started"]
    await w.step()
    assert len(w.told()) == count + 3


async def test_undo_of_the_final_after_the_champions_were_told(w: World) -> None:
    await w.step(played("eight", 6))
    await w.step(played("eight", 7))
    [champions] = [p for p in w.posts() if "Champions" in p["content"]]
    count = len(w.told())
    await w.step(played("eight", 6))
    assert since(w, count) == ["result_undone"]  # the final's teams stay: not told again
    assert w.data("result_undone")[0]["match"]["id"] == "7"
    [post] = [p for p in w.posts() if p["id"] == champions["id"]]
    assert post["content"].startswith("**Frost Open: the result is being corrected**")
    corrected = changed(played("eight", 7), 7, result=[7])
    game3 = copy.deepcopy(match(corrected, 7)) | {"id": 8, "slot": 3, "result": [7]}
    corrected["matches"].append(game3)
    corrected["champion"] = 7
    await w.step(corrected)
    assert since(w, count) == ["result_undone", "match_decided", "match_decided", "champions"]
    assert w.data("champions")[-1]["champions"]["name"] == "Team 7"
    finished = [p for p in w.posts() if "finished" in p["content"] or "corrected" in p["content"]]
    assert [p["id"] for p in finished] == [champions["id"]]  # edited, not posted twice
    assert "Champions: **Team 7** (P7a, P7b, P7c)" in finished[0]["content"]


async def test_undo_of_the_semifinal_tells_the_final_again(w: World) -> None:
    await w.step(played("eight", 6))
    count = len(w.told())
    semi_redone = changed(played("eight", 5), 5, result=[1, 5])
    final = match(semi_redone, 6)
    final["id"], final["teams"] = 10, [1, 5]
    second = match(semi_redone, 7)
    second["id"], second["teams"] = 11, [1, 5]
    await w.step(semi_redone)
    assert since(w, count) == ["result_undone", "match_decided", "round_started", "final_known"]
    assert [t["id"] for t in w.data("final_known")[-1]["teams"]] == ["1", "5"]


async def test_a_cancelled_season_is_no_undo(w: World) -> None:
    await w.step(played("eight", 4))
    count = len(w.told())
    await w.step(played("eight", 4, state="cancelled") | {"matches": []})
    assert since(w, count) == ["cancelled"]


async def test_the_result_undone_holds_nothing_private(w: World) -> None:
    await w.step(changed(played("eight", 4), 4, lobbyId="VEGAS-77"))
    await w.step(changed(played("eight", 3), 4, lobbyId="VEGAS-77", reportedBy=[7]))
    [undone] = w.data("result_undone")
    assert "result" not in undone["match"] and "VEGAS" not in repr(undone)
