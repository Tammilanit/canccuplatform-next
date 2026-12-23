"""The crew desk (#744; the admin control room brief, sheet 03): today's run of show down the page,
a now line, and on each item the live controls its kind and the person's rights allow."""

from __future__ import annotations

from datetime import UTC, date, datetime

from fakes import FakeParts
from lanstage_kit.rights import Session

from lanstage_admin.crew_desk import desk_head, desk_parts, desk_view

NOW = datetime(2026, 11, 7, 12, 0, tzinfo=UTC)
LATER = datetime(2030, 1, 1, tzinfo=UTC)
ITEMS = FakeParts().items
CREW = Session("u2", "Sami", frozenset({"agenda.items.write", "agenda.crew.read"}), LATER)


def rows(html: str) -> list[str]:
    return html.split('<li class="lanstage-desk__item')[1:]


def test_todays_items_in_order_with_a_now_line_before_the_next() -> None:
    html = desk_view(CREW, ITEMS, None, NOW, "UTC")
    titles = [r.split('class="lanstage-list__title">')[1].split("<")[0] for r in rows(html)]
    assert titles == ["Doors", "Group", "Dinner", "Raffle", "Briefing"]
    now_line = html.index("lanstage-desk__now")
    assert html.index(">Group<") < now_line < html.index(">Dinner<")
    assert "12:00" in html.split("lanstage-desk__now")[1][:200]


def test_delay_chips_open_the_desks_sheet_for_items_still_to_come() -> None:
    html = desk_view(CREW, ITEMS, None, NOW, "UTC")
    by_id = {r.split('data-item="')[1].split('"')[0]: r for r in rows(html)}
    for minutes in (5, 15, 30):
        sheet = f"/admin/desk?day=2026-11-07&amp;delay=dinner&amp;minutes={minutes}#desk-delay"
        assert f'href="{sheet}"' in by_id["dinner"]
    # A running item with an end may still be delayed; a past moment without an end may not.
    assert "delay=group&amp;minutes=5" in by_id["group"]
    assert "delay=" not in by_id["doors"]
    assert "Done" in by_id["doors"] and "Now" in by_id["group"]
    assert "desk-delay-title" not in html


def test_the_delay_sheet_picks_from_chips_and_hands_over_to_the_agendas_confirm() -> None:
    """Sheet 03, C: a delay is chips, never a typed number; the agenda's confirm then asks
    whether the later items move and whether attendees are told."""
    picked = desk_view(CREW, ITEMS, None, NOW, "UTC", delay="raffle", minutes=15)
    sheet = picked.split('id="desk-delay"')[1]
    assert "Delay Raffle" in sheet and "<input" not in sheet
    chips = [c.split(" min<")[0] for c in sheet.split('class="lanstage-chip"')[1:]]
    assert [c.rsplit("+", 1)[1] for c in chips] == ["5", "10", "15", "30"]
    assert 'minutes=15#desk-delay" aria-current="true"' in sheet
    assert "New start: 16:15" in sheet and "New end" not in sheet
    assert 'href="/agenda/items/raffle/delay?minutes=15">Delay 15 min</a>' in sheet
    assert 'href="/admin/desk?day=2026-11-07">Cancel</a>' in sheet
    unpicked = desk_view(CREW, ITEMS, None, NOW, "UTC", delay="raffle")
    assert "Pick how much later" in unpicked and "/agenda/items/raffle/delay" not in unpicked
    # Without the right to delay, or for an item the person may not read, there is no sheet.
    reader = Session("u7", "Ida", frozenset({"agenda.crew.read"}), LATER)
    assert "desk-delay-title" not in desk_view(reader, ITEMS, None, NOW, "UTC", delay="raffle")
    general = Session("u8", "Oona", frozenset({"agenda.items.write"}), LATER)
    assert "desk-delay-title" not in desk_view(general, ITEMS, None, NOW, "UTC", delay="briefing")


def test_the_delay_sheet_of_a_running_item_shows_its_new_end_never_a_past_start() -> None:
    """contracts/agenda.md, Delay: an item already running keeps its start and only its end
    moves. Group runs 11:00-13:00 and it is 12:00, so +15 ends it at 13:15."""
    sheet = desk_view(CREW, ITEMS, None, NOW, "UTC", delay="group", minutes=15)
    sheet = sheet.split('id="desk-delay"')[1]
    assert "New end: 13:15" in sheet and "11:15" not in sheet and "New start" not in sheet
    assert "Pick how much later it ends" in desk_view(CREW, ITEMS, None, NOW, "UTC", delay="group")
    # A started item without an end, or a done one, cannot be delayed: no sheet for it.
    assert "desk-delay-title" not in desk_view(CREW, ITEMS, None, NOW, "UTC", delay="doors")


def test_day_chips_show_another_day_of_the_event_without_a_now_line() -> None:
    days = [date(2026, 11, 6), date(2026, 11, 7), date(2026, 11, 8)]
    chips = desk_head(NOW, "UTC", None, days).split('aria-label="Days"')[1].split("</nav>")[0]
    assert ">Fri 6<" in chips and 'aria-current="page">Sat 7 · today<' in chips
    assert 'href="/admin/desk?day=2026-11-08"' in chips
    other = desk_view(CREW, ITEMS, None, NOW, "UTC", days=days, day=date(2026, 11, 8))
    assert "Nothing on the run of show on this day" in other
    assert "lanstage-desk__now" not in other
    # A one-day event has no chips: its desk is always today.
    assert 'aria-label="Days"' not in desk_head(NOW, "UTC", None, days[:1])


def test_an_items_own_part_is_one_tap_away_for_those_who_crew_it() -> None:
    both = Session("u3", "Lea", CREW.rights | {"tournament.crew.manage", "moments.take"}, LATER)
    by_id = {
        r.split('data-item="')[1].split('"')[0]: r
        for r in rows(desk_view(both, ITEMS, None, NOW, "UTC"))
    }
    assert 'href="/tournament/crew"' in by_id["group"]
    # Sheet 03: a moment's item is fired from On air, and skipped through the agenda's cancel.
    assert 'href="/moments/on-air">Fire now</a>' in by_id["raffle"]
    assert 'href="/agenda/items/raffle/cancel">Skip</a>' in by_id["raffle"]
    plain = desk_view(CREW, ITEMS, None, NOW, "UTC")
    assert 'href="/tournament/crew"' not in plain and 'href="/moments/on-air"' not in plain


def test_a_meal_opens_foods_orders_for_food_crew() -> None:
    meal = [{**i, "kind": "meal"} if i["id"] == "dinner" else i for i in ITEMS]
    food = Session("u9", "Sami", CREW.rights | {"pizza.order.manage"}, LATER)
    by_id = {
        r.split('data-item="')[1].split('"')[0]: r
        for r in rows(desk_view(food, meal, None, NOW, "UTC"))
    }
    assert 'href="/pizza/crew">Open orders</a>' in by_id["dinner"]
    assert "Open orders" not in desk_view(CREW, meal, None, NOW, "UTC")


def test_crew_items_only_for_those_who_may_read_them() -> None:
    moments = Session("u4", "Ville", frozenset({"moments.take", "moments.read"}), LATER)
    assert desk_parts(moments) == ["moments"]
    html = desk_view(moments, ITEMS, None, NOW, "UTC")
    assert [r.split('data-item="')[1].split('"')[0] for r in rows(html)] == ["raffle"]
    assert "Briefing" not in html


def test_general_crew_and_organisers_see_every_part() -> None:
    assert desk_parts(CREW) is None


def test_crew_of_no_part_see_the_run_of_show_they_may_read() -> None:
    # The on-duty preset: health and alerts only, no part's right and no run of show right.
    rights = frozenset({"admin.health.read", "admin.alerts.ack", "admin.alerts.mute"})
    on_duty = Session("u6", "Ari", rights, LATER)
    assert desk_parts(on_duty) is None
    html = desk_view(on_duty, ITEMS, None, NOW, "UTC")
    ids = [r.split('data-item="')[1].split('"')[0] for r in rows(html)]
    assert ids == ["doors", "group", "dinner", "raffle"]
    assert "Nothing on the run of show today" not in html


def test_an_empty_day_and_an_agenda_that_does_not_answer() -> None:
    assert "Nothing on the run of show today" in desk_view(CREW, [], None, NOW, "UTC")
    gone = desk_view(CREW, None, None, NOW, "UTC")
    assert "The run of show didn&#x27;t answer" in gone and 'href="/agenda/"' in gone


def test_a_modules_crew_with_no_items_today_is_told_so() -> None:
    food = Session("u5", "Noa", frozenset({"pizza.order.manage"}), LATER)
    html = desk_view(food, ITEMS, None, NOW, "UTC")
    assert "None of today&#x27;s items are Food&#x27;s" in html
    assert 'href="/pizza/crew"' in html


def test_an_item_ending_at_midnight_stays_on_its_own_day() -> None:
    late = {
        **ITEMS[0],
        "id": "lan",
        "title": "Late game",
        "starts_at": "2026-11-07T22:00:00Z",
        "ends_at": "2026-11-08T00:00:00Z",
    }
    days = [date(2026, 11, 7), date(2026, 11, 8)]
    today = desk_view(CREW, [late], None, NOW, "UTC", days=days, day=date(2026, 11, 7))
    assert "Late game" in today
    next_day = desk_view(CREW, [late], None, NOW, "UTC", days=days, day=date(2026, 11, 8))
    assert "Late game" not in next_day
    # One that runs past midnight is on both days.
    past = {**late, "ends_at": "2026-11-08T00:30:00Z"}
    assert "Late game" in desk_view(CREW, [past], None, NOW, "UTC", days=days, day=days[1])


def test_a_part_switched_off_leaves_the_desk_but_its_items_stay() -> None:
    """#745: an item of a part switched off stays on the run of show, without the part's own
    action; the part's link leaves Your part."""
    meal = [{**i, "kind": "meal"} if i["id"] == "dinner" else i for i in ITEMS]
    rights = {"tournament.crew.manage", "moments.take", "pizza.order.manage"}
    crew = Session("u3", "Lea", CREW.rights | rights, LATER)
    off = ("tournament", "moments", "pizza")
    by_id = {
        r.split('data-item="')[1].split('"')[0]: r
        for r in rows(desk_view(crew, meal, None, NOW, "UTC", off=off))
    }
    assert {"group", "raffle", "dinner"} <= by_id.keys()
    assert 'href="/tournament/crew"' not in by_id["group"]
    assert "Fire now" not in by_id["raffle"] and "Skip" not in by_id["raffle"]
    assert "Open orders" not in by_id["dinner"]
    food = Session("u9", "Sami", frozenset({"pizza.order.manage"}), LATER)
    assert 'href="/pizza/crew"' in desk_view(food, ITEMS, None, NOW, "UTC")
    assert 'href="/pizza/crew"' not in desk_view(food, ITEMS, None, NOW, "UTC", off=("pizza",))
