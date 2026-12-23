"""`/admin/` by role (#744; the admin control room brief, sheets 02 and 03): organisers land on the
control center, crew on the crew desk, a module's crew on the desk of their module's items."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from conftest import START, World, owner_and_member
from fakes import FakeParts
from lanstage_kit.page_check import page_problems
from lanstage_kit.rights import Session
from test_dev_sign_in import mint

from lanstage_admin.alert_rules import Incident
from lanstage_admin.control_center import Home, control_center_view
from lanstage_admin.roles import EVENT_ADMIN_RIGHTS
from lanstage_admin.tiles import Reads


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
    main = r.text.split("<main")[1]
    # Sheet 02's order: the actions, now and next, needs you, the tiles, then the two cards.
    marks = [
        "lanstage-quick",
        'id="home-now"',
        'id="home-needs-you"',
        'id="home-parts"',
        'id="home-modules"',
        'id="home-basics"',
    ]
    at = [main.index(m) for m in marks]
    assert at == sorted(at)
    assert "lanstage-pagehead__desc" not in main and "Everything on time" in main
    for words in ("Screens", "Food", "Run of show", "Run of show →", "Health →"):
        assert words in main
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
        'href="/pizza/crew"',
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
    # Its count, and each row's one-tap way on.
    assert '<span class="lanstage-count">6</span>' in needs
    assert 'href="/admin/health-view/incidents/inc-b"' in needs and ">Open</a>" in needs


async def test_needs_you_lists_a_food_order_not_called_in(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    waiting = {
        "id": "o2",
        "seq": 2,
        "pizzeria_name": "Pizzeria Demo",
        "holder_name": "Sami",
        "closed_at": "2030-01-01T09:40:00Z",
    }
    world.parts.status["pizza"] = {**world.parts.status["pizza"], "not_called_in": [waiting]}
    r = await world.browser(owner).get("/admin/")
    needs = r.text.split('id="home-needs-you"')[1].split("</section>")[0]
    assert "Pizza order 2 is not called in yet" in needs
    assert "Held by Sami · Pizzeria Demo · ordering closed at" in needs
    assert 'href="/pizza/crew/orders/o2"' in needs and ">Open order</a>" in needs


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


def test_crew_items_stay_off_the_control_center_without_the_crew_read() -> None:
    # Rights are granted one by one (contracts/tenants.md): settings and run of show edits, but
    # not agenda.crew.read. After the raffle, the next item is the crew-only briefing.
    rights = frozenset({"admin.settings.read", "agenda.items.write"})
    member = Session("u9", "Kai", rights, datetime(2030, 1, 1, tzinfo=UTC))
    after_raffle = datetime(2026, 11, 7, 16, 30, tzinfo=UTC)
    reads = Reads(FakeParts().items)
    home = Home(None, None, reads, None, False)
    html = control_center_view(member, home, after_raffle, "UTC")
    assert "Briefing" not in html and "/agenda/items/briefing/delay" not in html
    crew = Session("u9", "Kai", rights | {"agenda.crew.read"}, datetime(2030, 1, 1, tzinfo=UTC))
    html = control_center_view(crew, home, after_raffle, "UTC")
    assert "Briefing" in html and 'href="/agenda/items/briefing/delay"' in html


def test_a_part_switched_off_gets_no_tile() -> None:
    """Sheet 02: parts switched off have no tile; the Modules card names them as off."""
    owner = Session("u1", "Owner", EVENT_ADMIN_RIGHTS, datetime(2030, 1, 1, tzinfo=UTC))
    parts = FakeParts()
    reads = Reads(parts.items, dict(parts.status))
    off = {
        "flags": {
            "pizza.enabled": False,
            "notify.enabled": False,
            "tournament.enabled": False,
            "screen.enabled": True,
        }
    }
    html = control_center_view(owner, Home(None, off, reads, None, False), START, "UTC")
    tiles = html.split('id="home-parts"')[1].split("</section>")[0]
    assert ">Screens<" in tiles and ">Run of show<" in tiles and ">Moments<" in tiles
    # Off: Food, the tournament, and Notify's two (People's count is Notify's read).
    for title in (">Food<", ">Tournament<", ">Notifications<", ">People<"):
        assert title not in tiles
    assert "(Food, Tournament, Notifications)" in html.split('id="home-modules"')[1]
    on = control_center_view(owner, Home(None, None, reads, None, False), START, "UTC")
    assert ">Food<" in on.split('id="home-parts"')[1].split("</section>")[0]


def test_quick_actions_of_a_part_switched_off_go_too() -> None:
    """#745: Announce and Fire are Moments', Open food orders Food's."""
    owner = Session("u1", "Owner", EVENT_ADMIN_RIGHTS, datetime(2030, 1, 1, tzinfo=UTC))
    reads = Reads(FakeParts().items, {})
    off = {"flags": {"pizza.enabled": False, "moments.enabled": False}}
    html = control_center_view(owner, Home(None, off, reads, None, False), START, "UTC")
    quick = html.split('class="lanstage-quick"')[1].split("</nav>")[0]
    assert "/agenda/add" in quick
    for href in ("/moments/announce", "/moments/on-air", "/pizza/crew"):
        assert href not in quick, href


def test_next_items_on_another_day_name_the_day() -> None:
    """At 23:00 the next morning's breakfast is no "09:00" of today: `when()` adds the day."""
    owner = Session("u1", "Owner", EVENT_ADMIN_RIGHTS, datetime(2030, 1, 1, tzinfo=UTC))
    parts = FakeParts()
    breakfast = {**parts.items[0], "id": "breakfast", "title": "Breakfast"}
    breakfast |= {"starts_at": "2026-11-08T09:00:00Z", "ends_at": None}
    late = datetime(2026, 11, 7, 23, 0, tzinfo=UTC)
    html = control_center_view(
        owner, Home(None, None, Reads([breakfast]), None, False), late, "UTC"
    )
    nexts = html.split("lanstage-nownext__list")[1].split("</ul>")[0]
    assert "Sun 09:00</time> Breakfast" in nexts
