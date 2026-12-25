"""Notify's part of For you (#1557, D18 B): `GET /api/notify/me/summary`, the person's followed
run-of-show items still to come as cards, by the convention of contracts/README.md (Your own
things), read from the agenda as the person reads it. Members only, by today's seam (P11)."""

from __future__ import annotations

from typing import Any

import pytest
from conftest import Env, at
from topics import schedule

from lanstage_notify import me_summary


def item(item_id: str, starts: int, **over: Any) -> dict[str, Any]:
    return {
        "id": item_id,
        "title": f"Item {item_id}",
        "location": "Stage",
        "starts_at": at(starts),
        "ends_at": at(starts + 30),
        "delay_minutes": 0,
        "status": "scheduled",
        **over,
    }


async def follow(env: Env, *item_ids: str) -> None:
    for item_id in item_ids:
        async with env.client() as c:
            r = await c.put(
                f"/api/notify/me/follows/schedule/{item_id}", headers=env.rights.sign_in("u_a")
            )
        assert r.status_code in (200, 201)


async def summary(env: Env, user: str | None = "u_a", query: str = "") -> Any:
    async with env.client() as c:
        return await c.get(
            f"/api/notify/me/summary{query}", headers=env.rights.sign_in(user) if user else {}
        )


@pytest.fixture
async def followed(env: Env) -> Env:
    assert (await env.register(schedule())).status_code == 200
    env.hub.schedule = {
        "state": "ok",
        "kinds": {},
        "items": [
            item("over", -90),
            item("running", -10),
            item("later", 120, delay_minutes=15, location=None),
            item("soon", 40),
            item("gone", 50, status="cancelled"),
            item("unfollowed", 20),
        ],
    }
    await follow(env, "over", "running", "later", "soon", "gone")
    return env


async def test_followed_items_still_to_come_are_cards_in_time_order(followed: Env) -> None:
    r = await summary(followed)
    assert r.status_code == 200
    cards = r.json()["cards"]
    assert [c["key"] for c in cards] == ["item:running", "item:soon", "item:later"]
    assert cards[0] == {
        "key": "item:running",
        "at": at(-10),
        "title": "Item running",
        "text": "On now · Stage",
        "url": "/notify/schedule/running",
    }
    assert cards[1]["text"] == "Followed · Stage"
    assert cards[2]["text"] == "Followed · +15 min"
    finnish = (await summary(followed, query="?lang=fi")).json()["cards"]
    # #1604: one followed item is "Seurattu"; the Schedule's filter keeps "Seuratut".
    assert [c["text"] for c in finnish[1:]] == ["Seurattu · Stage", "Seurattu · +15 min"]
    # Read as the person reads the agenda: what they may see is what they get.
    assert followed.hub.asked_schedule[-1][1] == "lanstage_session=u_a"


async def test_nothing_followed_is_an_empty_list_without_reading_the_agenda(env: Env) -> None:
    r = await summary(env)
    assert r.status_code == 200 and r.json() == {"cards": []}
    assert env.hub.asked_schedule == []


async def test_an_agenda_that_does_not_answer_gives_no_cards(followed: Env) -> None:
    followed.hub.schedule = {"state": "down"}
    assert (await summary(followed)).json() == {"cards": []}


async def test_a_guest_is_401_and_somebody_the_seam_says_no_to_is_403(
    followed: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    r = await summary(followed, None)
    assert r.status_code == 401 and r.json()["error"]["code"] == "not_signed_in"
    monkeypatch.setattr(me_summary, "is_member", lambda user_id: False)
    r = await summary(followed)
    assert r.status_code == 403 and r.json()["error"]["code"] == "not_a_member"
