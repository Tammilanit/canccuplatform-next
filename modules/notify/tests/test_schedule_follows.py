"""Following run-of-show items (#1556, D7 A with the product owner's note): a member follows any
number of items of the `schedule` topic's personal part, and each followed item is told about at
its reminder, when it moves and when it is cancelled, each once, also for somebody whose phone has
the event-wide Schedule part on. Membership is today's seam (access.is_member, P11): a fake that
says no keeps followers from following and from hearing."""

from __future__ import annotations

from typing import Any

import pytest
from conftest import Env, at
from test_delivery import statuses
from topics import schedule

from lanstage_notify import consumer, delivery, follows

ITEMS = [f"it{n}" for n in range(1, 6)]
TITLES = {i: f"Item {i[2:]}" for i in ITEMS}


def item(item_id: str, starts: int = 30, **over: Any) -> dict[str, Any]:
    return {
        "id": item_id,
        "title": TITLES.get(item_id, item_id),
        "kind": "activity",
        "starts_at": at(starts),
        "ends_at": at(starts + 30),
        "planned_starts_at": at(starts),
        "visibility": "public",
        "status": "scheduled",
        "notify_channels": ["screen", "push"],
        **over,
    }


async def follow(env: Env, user: str, item_id: str) -> int:
    async with env.client() as c:
        r = await c.put(
            f"/api/notify/me/follows/schedule/{item_id}", headers=env.rights.sign_in(user)
        )
    return r.status_code


async def told(env: Env, phone: str) -> list[tuple[str, str]]:
    """What a phone was pushed, as (part, title) by the notification each push names."""
    out = []
    async with env.db.tenant("ev-a") as conn:
        for push in env.push.to(phone):
            row = await conn.fetchrow(
                "SELECT part, title FROM notify_notifications WHERE id = $1", push["id"]
            )
            out.append((row["part"], row["title"]))
    return out


async def reminder(env: Env, item_id: str, n: int) -> None:
    data = {"item": item(item_id, 10), "lead_minutes": 10, "leads_minutes": [30, 10]}
    await env.emit("ev-a", "agenda.reminder.triggered", data, id=f"r{n}")


async def setup(env: Env) -> None:
    assert (await env.register(schedule())).status_code == 200
    # The phone keeps the event-wide Schedule part on (its default) beside the personal one.
    assert (await env.subscribe("a1", env.rights.sign_in("u_a"))).is_success
    for i in ITEMS:
        assert await follow(env, "u_a", i) == 201


async def test_five_followed_one_moved_one_cancelled_each_told_once(env: Env) -> None:
    await setup(env)
    await env.subscribe("guest")
    moved = {"item": item("it2", 45, planned_starts_at=at(30)), "minutes": 15, "announce": True}
    await env.emit("ev-a", "agenda.item.delayed", moved, id="d1", correlation_id="c1")
    await env.emit("ev-a", "agenda.item.cancelled", {"item": item("it3", 40)}, id="x1")
    assert await told(env, "a1") == [
        ("personal", "Item 2 moved"),
        ("personal", "Item 3 cancelled"),
    ]
    # A guest hears the event-wide news of the same changes, once each.
    assert len(env.push.to("guest")) == 2
    env.push.received.clear()
    for n, i in enumerate(("it1", "it4", "it5")):
        await reminder(env, i, n)
    assert await told(env, "a1") == [
        ("personal", "Item 1 at " + at(10)[11:16]),
        ("personal", "Item 4 at " + at(10)[11:16]),
        ("personal", "Item 5 at " + at(10)[11:16]),
    ]
    async with env.client() as c:
        r = await c.get("/api/notify/inbox", headers=env.rights.sign_in("u_a"))
    titles = [n["title"] for n in r.json()["notifications"]]
    # The inbox shows each piece of news once too: the follower's own copy.
    assert sorted(titles) == sorted(
        ["Item 2 moved", "Item 3 cancelled"] + [f"Item {k} at {at(10)[11:16]}" for k in "145"]
    )


async def test_a_follower_with_the_event_part_off_hears_only_the_followed_items(env: Env) -> None:
    assert (await env.register(schedule())).status_code == 200
    prefs = {"schedule": {"event": False, "personal": True}}
    assert (await env.subscribe("a1", env.rights.sign_in("u_a"), prefs)).is_success
    assert await follow(env, "u_a", "it1") == 201
    await reminder(env, "it1", 1)
    await reminder(env, "it9", 2)  # nobody follows it
    assert await told(env, "a1") == [("personal", "Item 1 at " + at(10)[11:16])]


async def test_a_far_off_move_and_cancel_reach_followers_only(env: Env) -> None:
    """The event-wide part tells only of changes within two hours; a follower hears of any."""
    await setup(env)
    far = {"item": item("it1", 600, planned_starts_at=at(580)), "minutes": 20, "announce": True}
    await env.emit("ev-a", "agenda.item.delayed", far, id="d1", correlation_id="c1")
    quiet = {"item": item("it4", 610), "minutes": 5, "announce": False}
    await env.emit("ev-a", "agenda.item.delayed", quiet, id="d2", correlation_id="c2")
    await env.emit("ev-a", "agenda.item.cancelled", {"item": item("it2", 700)}, id="x1")
    assert await told(env, "a1") == [
        ("personal", "Item 1 moved"),
        ("personal", "Item 2 cancelled"),
    ]


async def test_a_removed_item_takes_its_follows_with_it(env: Env) -> None:
    await setup(env)
    data = {"item_id": "it2", "visibility": "public", "agenda_version": 3}
    await env.emit("ev-a", "agenda.item.removed", data, id="rm1")
    async with env.db.tenant("ev-a") as conn:
        assert await follows.followers(conn, "schedule", "it2") == []
        assert await follows.followers(conn, "schedule", "it1") == ["u_a"]


async def test_a_quiet_hours_item_and_a_crew_item_tell_nobody(env: Env) -> None:
    await setup(env)
    data = {"item": item("it1", 10, kind="quiet_hours"), "lead_minutes": 10, "leads_minutes": [10]}
    await env.emit("ev-a", "agenda.reminder.triggered", data, id="q1")
    data = {"item": item("it4", 10, visibility="crew"), "lead_minutes": 10, "leads_minutes": [10]}
    await env.emit("ev-a", "agenda.reminder.triggered", data, id="q2")
    assert env.push.to("a1") == [] and await statuses(env) == []


async def test_following_needs_a_member_by_todays_seam(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    """P11: membership is access.is_member until joining exists; a fake that says no refuses
    the follow and keeps an earlier follower from hearing."""
    await setup(env)
    monkeypatch.setattr(follows, "is_member", lambda user_id: False)
    monkeypatch.setattr(consumer, "is_member", lambda user_id: False)
    monkeypatch.setattr(delivery, "is_member", lambda user_id: False)
    assert await follow(env, "u_b", "it1") == 403
    await reminder(env, "it1", 1)
    assert [part for part, _ in await told(env, "a1")] == ["event"]
