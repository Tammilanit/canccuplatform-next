"""`/admin/` by role (#744; the admin control room brief, sheets 02 and 03): organisers land on the
control center, crew on the crew desk, a module's crew on the desk of their module's items."""

from __future__ import annotations

from datetime import timedelta

import pytest
from conftest import START, World, owner_and_member
from lanstage_kit.page_check import page_problems
from test_dev_sign_in import mint

from lanstage_admin.alert_rules import Incident


def incident(key: str, minutes_ago: int, *, acked: bool = False) -> Incident:
    return Incident(
        id=f"inc-{key}",
        subject=f"screen:{key}",
        kind="screen_dark",
        state="down",
        name=f"Screen {key}",
        audience="event",
        opened_at=START - timedelta(minutes=minutes_ago),
        acked_at=START if acked else None,
        acked_by="u1" if acked else None,
    )


async def test_an_organiser_lands_on_the_control_center(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    r = await world.browser(owner).get("/admin/")
    assert r.status_code == 200
    assert "<title>Control center" in r.text
    for words in ("Now", "Next", "The event", "Screens", "Food", "Run of show", "Event basics"):
        assert words in r.text
    # The tiles read each part as admin's service, for the request's own event.
    asked = {q.url.path: q for q in world.parts.seen}
    assert asked["/internal/pizza/status"].url.params["tenant_id"] == "demo"
    assert "x-lanstage-service" in asked["/internal/pizza/status"].headers
    assert page_problems(r.text) == []


async def test_quick_actions_follow_the_rights(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    r = await world.browser(owner).get("/admin/")
    for href in (
        'href="/moments/announce"',
        'href="/agenda/add"',
        'href="/moments/on-air"',
        'href="/admin/desk"',
        # Delay next item opens the agenda's own confirm for the next item.
        'href="/agenda/items/dinner/delay"',
    ):
        assert href in r.text


async def test_a_part_that_does_not_answer_never_blocks_the_page(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    world.parts.down = {"pizza", "agenda"}
    r = await world.browser(owner).get("/admin/")
    assert r.status_code == 200
    assert "Open Food to check" in r.text and "7 of 8" in r.text
    assert "The run of show didn&#x27;t answer" in r.text


async def test_needs_you_ranks_the_open_incidents_and_caps_at_four(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    assert world.alerts is not None
    found = [incident(k, m) for k, m in (("a", 5), ("b", 30), ("c", 10), ("d", 2), ("e", 1))]
    acked = incident("f", 60, acked=True)
    await world.alerts.store.save("demo", [*found, acked])
    r = await world.browser(owner).get("/admin/")
    needs = r.text.split('id="home-needs-you"')[1].split("</section>")[0]
    # Unacked first, oldest first; four rows and "+2 more" to Health, which keeps the full list.
    order = [needs.index(f"inc-{k}") for k in ("b", "c", "a", "d")]
    assert order == sorted(order)
    assert "inc-e" not in needs and "inc-f" not in needs
    assert "+2 more" in needs and 'href="/admin/health-view"' in needs


async def test_nothing_needs_you_says_so(world: World, caplog: pytest.LogCaptureFixture) -> None:
    owner, _ = await owner_and_member(world, caplog)
    r = await world.browser(owner).get("/admin/")
    assert "Nothing needs you" in r.text


async def test_an_organiser_opens_the_crew_desk_too(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    r = await world.browser(owner).get("/admin/desk")
    assert r.status_code == 200 and "<title>Crew desk" in r.text
    assert "Group" in r.text and "Dinner" in r.text
    assert page_problems(r.text) == []


async def test_a_modules_crew_lands_on_their_modules_desk(world: World) -> None:
    crew = await mint(world, {"run": "r1", "role": "crew"})
    r = await world.browser(crew["session"]).get("/admin/")
    assert r.status_code == 200 and "<title>Crew desk" in r.text
    # Tournament crew: only the tournament's items, a link to its page, and no delay they may
    # not make.
    assert "Group" in r.text and "Dinner" not in r.text
    assert 'href="/tournament/crew"' in r.text
    assert "/delay" not in r.text
    assert "control center" not in r.text.lower()
    assert page_problems(r.text) == []


async def test_a_person_without_a_role_still_goes_to_sign_in(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    _, member = await owner_and_member(world, caplog)
    for path in ("/admin/", "/admin/desk"):
        r = await world.browser(member).get(path)
        assert r.status_code == 303 and r.headers["location"] == "/admin/sign-in"
