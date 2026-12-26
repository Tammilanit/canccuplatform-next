""" "Before the doors open" on the control center (#1599; drawings ready-1280, ready-390 and
golive-390): what is left while the event is a draft, worst first, with its fix; the rest folded;
a part off or silent left out and said; and the go-live question."""

from __future__ import annotations

from datetime import timedelta

import pytest
from conftest import PUBLIC, START, World, owner_and_member
from fake_readiness import check
from lanstage_kit.page_check import page_problems
from lanstage_kit.readiness import parse_readiness
from lanstage_kit.rights import Session

from lanstage_admin.ready_list import doors_line, go_live_question, ready_section
from lanstage_admin.ready_reads import Readiness, crew_check

CHECK_PATHS = {"screen", "agenda", "theming", "bot", "tenants"} | {
    "pizza",
    "tournament",
    "games",
    "moments",
}
ORIGIN = {"origin": PUBLIC}


def three_left(world: World) -> None:
    """The drawing's state: the bot not in Discord (serious), a zone without a screen and two
    items without an end (minor), the rest ready."""
    r = world.parts.readiness
    r["bot"][0] = check(
        "bot.discord", "Discord", ready=False, severity="serious", read="bot.connection.read"
    )
    r["screen"][0] = check("screen.zones", "screens", ready=False, read="screen.devices.read")
    r["agenda"][1] = check("agenda.ends", "end times", ready=False, read="agenda.crew.read")


async def draft_owner(world: World, caplog: pytest.LogCaptureFixture) -> str:
    owner, _ = await owner_and_member(world, caplog)
    world.tenants.status = "draft"
    return owner


def asked(world: World) -> set[str]:
    return {
        q.url.host for q in world.parts.seen if q.url.path == f"/internal/{q.url.host}/readiness"
    }


async def test_a_draft_shows_what_is_left_worst_first(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner = await draft_owner(world, caplog)
    three_left(world)
    r = await world.browser(owner).get("/admin/")
    assert r.status_code == 200
    main = r.text.split("<main")[1]
    assert "Before the doors open" in main
    # 12 ready of the parts' 15 checks and admin's own crew check: nobody else has a role.
    assert "12 of 16 ready" in main
    at = [
        main.index(f'data-check="{c}"')
        for c in ("bot.discord", "screen.zones", "agenda.ends", "admin.crew")
    ]
    assert at == sorted(at)
    assert main.index("Before the doors open") < main.index("lanstage-quick")
    assert 'href="/fix/bot.discord">Fix Discord</a>' in main
    assert "Why Discord matters." in main
    # What is ready, folded into one row that opens without JavaScript.
    assert "<details>" in main and "12 things are ready" in main
    assert "Run of show, theme, bot&#x27;s channels, Wi-Fi, doors&#x27; time, pizzeria and" in main
    assert asked(world) == CHECK_PATHS
    assert page_problems(r.text) == []


async def test_a_live_event_has_no_list_and_asks_nothing(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    three_left(world)
    r = await world.browser(owner).get("/admin/")
    assert "Before the doors open" not in r.text and "Go live" not in r.text
    assert asked(world) == set()


async def test_everything_ready_is_one_calm_line(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner = await draft_owner(world, caplog)
    await give_the_member_a_role(world)
    r = await world.browser(owner).get("/admin/")
    main = r.text.split("<main")[1]
    assert "Everything is ready for the doors." in main
    assert "of 16 ready" not in main and "<details>" not in main


async def give_the_member_a_role(world: World) -> None:
    users = await world.auth.users()
    owner = next(u.id for u, role in users if role == "owner")
    member = next(u.id for u, role in users if role is None)
    await world.auth.set_role(member, "admin", owner)


@pytest.mark.parametrize("part", sorted(CHECK_PATHS))
async def test_a_part_that_does_not_answer_is_left_out_and_said(
    world: World, caplog: pytest.LogCaptureFixture, part: str
) -> None:
    owner = await draft_owner(world, caplog)
    world.parts.down.add(part)
    r = await world.browser(owner).get("/admin/")
    main = r.text.split("<main")[1]
    for c in world.parts.readiness[part]:
        assert f'data-check="{c["id"]}"' not in main
    assert "Not checked:" in main and "(no answer)" in main
    assert "Before the doors open" in main  # the rest still draws


@pytest.mark.parametrize("part", ["screen", "bot", "pizza", "tournament", "games", "moments"])
async def test_a_part_switched_off_is_not_asked(
    world: World, caplog: pytest.LogCaptureFixture, part: str
) -> None:
    owner = await draft_owner(world, caplog)
    world.event["off"] = part  # the resolver's flags: the part's `<module>.enabled` is off
    world.tenants.flags[f"{part}.enabled"] = False
    r = await world.browser(owner).get("/admin/")
    assert part not in asked(world)
    assert "(switched off)" in r.text.split("<main")[1]


async def test_a_food_and_a_tournament_row(world: World, caplog: pytest.LogCaptureFixture) -> None:
    """#1602's shot: a pizzeria without its menu and a session whose start has passed."""
    owner = await draft_owner(world, caplog)
    await give_the_member_a_role(world)
    r = world.parts.readiness
    r["pizza"][1] = check("pizza.menu", "food menu", ready=False, read="pizza.menu.write")
    r["tournament"][1] = check(
        "tournament.times", "tournament times", ready=False, read="tournament.crew.manage"
    )
    main = (await world.browser(owner).get("/admin/")).text.split("<main")[1]
    assert "14 of 16 ready" in main
    assert 'data-check="pizza.menu"' in main and 'data-check="tournament.times"' in main
    assert 'href="/fix/pizza.menu">Fix food menu</a>' in main


def test_a_part_answering_nonsense_reads_as_no_answer() -> None:
    assert parse_readiness({"nope": 1}) is None


ALL = Readiness(
    tuple(
        parse_readiness(
            {
                "checks": [
                    check(
                        "bot.discord",
                        "Discord",
                        ready=False,
                        severity="serious",
                        read="bot.connection.read",
                        fix="admin.rights.write",
                    ),
                    check(
                        "screen.zones",
                        "screens",
                        ready=False,
                        read="screen.devices.read",
                        fix="screen.devices.pair",
                    ),
                    check(
                        "agenda.ends",
                        "end times",
                        ready=False,
                        read="agenda.crew.read",
                        fix="agenda.items.write",
                    ),
                    check("theming.published", "theme", read="theming.theme.write"),
                ]
            }
        )
        or []
    )
)


def session(*rights: str) -> Session:
    return Session("u_crew", "Sami", frozenset(rights), START + timedelta(hours=1))


def test_a_crew_member_sees_the_rows_of_their_own_rights_only() -> None:
    crew = session("screen.devices.read", "agenda.crew.read", "agenda.items.write")
    html = ready_section(crew, ALL)
    assert 'data-check="screen.zones"' in html and 'data-check="agenda.ends"' in html
    assert "bot.discord" not in html and "Theme" not in html
    assert "2 of 2" not in html and "0 of 2 ready" in html
    # The fix's button only for its right: the run of show's, not pairing a screen.
    assert 'href="/fix/agenda.ends"' in html and 'href="/fix/screen.zones"' not in html
    assert ready_section(session("pizza.order.manage"), ALL) == ""


def test_the_question_names_every_thing_left_for_the_event_admin_only() -> None:
    admin = session("tenants.lifecycle.write")
    html = go_live_question(admin, ALL)
    assert "Go live with 3 things left?" in html
    for text in ("Discord is not ready", "Screens is not ready", "End times is not ready"):
        assert text in html
    assert 'name="anyway" value="1"' in html and "Go live anyway" in html and "Not yet" in html
    assert go_live_question(session("screen.devices.read"), ALL) == ""
    nothing_left = Readiness(tuple(c for c in ALL.checks if c.ready))
    assert go_live_question(admin, nothing_left) == ""


def test_crew_needs_someone_besides_the_owner() -> None:
    assert crew_check([("u1", "owner"), ("u2", None)]).ready is False
    assert crew_check([("u1", "owner"), ("u2", "admin")]).ready is True


def test_doors_count_down_from_the_start() -> None:
    assert "Doors open in 18 h" in doors_line((START + timedelta(hours=18)).isoformat(), START)
    assert "in 25 min" in doors_line((START + timedelta(minutes=25)).isoformat(), START)
    assert "in 3 days" in doors_line((START + timedelta(days=3)).isoformat(), START)
    assert doors_line((START - timedelta(hours=1)).isoformat(), START) == ""
    assert doors_line(None, START) == ""


async def test_going_live_with_three_left_asks_and_names_them(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner = await draft_owner(world, caplog)
    three_left(world)
    await give_the_member_a_role(world)  # admin's own check ready: three things left
    browser = world.browser(owner)
    page = await browser.get("/admin/")
    assert 'action="/admin/go-live"' in page.text
    r = await browser.post("/admin/go-live", headers=ORIGIN)
    assert r.status_code == 303 and r.headers["location"] == "/admin/?go-live=ask"
    assert world.tenants.status == "draft"
    question = (await browser.get("/admin/?go-live=ask")).text
    assert "Go live with 3 things left?" in question
    for text in ("Discord is not ready", "Screens is not ready", "End times is not ready"):
        assert text in question
    assert "Nobody but the owner has a role" not in question
    assert page_problems(question) == []
    r = await browser.post("/admin/go-live", data={"anyway": "1"}, headers=ORIGIN)
    assert r.status_code == 303 and r.headers["location"] == "/admin/"
    assert world.tenants.status == "live"
    sent = [q for q in world.tenants.seen if q.url.path == "/api/tenants/current/status"]
    assert len(sent) == 1 and b'"revision":3' in sent[0].content.replace(b" ", b"")
    after = (await browser.get("/admin/")).text
    assert "Before the doors open" not in after


async def test_going_live_with_nothing_left_does_not_ask(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner = await draft_owner(world, caplog)
    await give_the_member_a_role(world)
    r = await world.browser(owner).post("/admin/go-live", headers=ORIGIN)
    assert r.status_code == 303 and r.headers["location"] == "/admin/"
    assert world.tenants.status == "live"


def test_the_folded_row_names_six_and_counts_the_rest() -> None:
    names = ["screens", "run of show", "theme", "Wi-Fi", "crew", "food menu", "a", "b", "c"]
    ready = [check(f"x.{i}", n, read="r") for i, n in enumerate(names)]
    left = [check("y.0", "bot", ready=False, read="r")]
    parsed = parse_readiness({"checks": ready + left}) or []
    html = ready_section(session("r"), Readiness(tuple(parsed)))
    assert "9 things are ready" in html
    assert "Screens, run of show, theme, Wi-Fi, crew, food menu and three more" in html
    assert html.count("<li>") == 9  # every name once the row opens


async def test_the_crew_desk_shows_the_list_while_a_draft(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    three_left(world)
    world.event["status"] = "draft"
    desk = (await world.browser(owner).get("/admin/desk")).text.split("<main")[1]
    assert "Before the doors open" in desk and 'data-check="bot.discord"' in desk
    assert "Go live" not in desk  # going live is the control center's


async def test_the_crew_desk_of_a_live_event_has_no_list(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    three_left(world)
    desk = (await world.browser(owner).get("/admin/desk")).text
    assert "Before the doors open" not in desk and asked(world) == set()
