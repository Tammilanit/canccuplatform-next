"""The crew desk (#744; the admin control room brief, sheet 03): today's run of show down the page,
a now line, and on each item the live controls its kind and the person's rights allow."""

from __future__ import annotations

from datetime import UTC, datetime

from fakes import FakeParts
from lanstage_kit.rights import Session

from lanstage_admin.crew_desk import desk_parts, desk_view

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


def test_delay_chips_open_the_agendas_confirm_for_items_still_to_come() -> None:
    html = desk_view(CREW, ITEMS, None, NOW, "UTC")
    by_id = {r.split('data-item="')[1].split('"')[0]: r for r in rows(html)}
    for minutes in (5, 15, 30):
        assert f'href="/agenda/items/dinner/delay?minutes={minutes}"' in by_id["dinner"]
    # A running item with an end may still be delayed; a past moment without an end may not.
    assert "/agenda/items/group/delay?minutes=5" in by_id["group"]
    assert "/delay" not in by_id["doors"]
    assert "Done" in by_id["doors"] and "Now" in by_id["group"]


def test_an_items_own_part_is_one_tap_away_for_those_who_crew_it() -> None:
    both = Session("u3", "Lea", CREW.rights | {"tournament.crew.manage", "moments.take"}, LATER)
    by_id = {
        r.split('data-item="')[1].split('"')[0]: r
        for r in rows(desk_view(both, ITEMS, None, NOW, "UTC"))
    }
    assert 'href="/tournament/crew"' in by_id["group"]
    assert 'href="/moments/on-air"' in by_id["raffle"]
    plain = desk_view(CREW, ITEMS, None, NOW, "UTC")
    assert 'href="/tournament/crew"' not in plain and 'href="/moments/on-air"' not in plain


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
