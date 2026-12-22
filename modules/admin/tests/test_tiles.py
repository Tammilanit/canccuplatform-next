"""The control center's tiles (#744; the admin control room brief, sheet 02): each part's one small
status in words, and "No answer" for a part that did not answer (E2)."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from lanstage_kit.rights import Session

from lanstage_admin.roles import ROLE_RIGHTS
from lanstage_admin.tiles import Reads, now_and_next, tiles_for

NOW = datetime(2026, 11, 7, 18, 12, tzinfo=UTC)
OWNER = Session("u1", "Mira", ROLE_RIGHTS["owner"], datetime(2030, 1, 1, tzinfo=UTC))


def item(key: str, start: str, end: str | None = None, **more: Any) -> dict[str, Any]:
    starts = f"2026-11-07T{start}:00Z"
    ends = f"2026-11-07T{end}:00Z" if end else None
    return {
        "id": key,
        "title": key.capitalize(),
        "kind": "other",
        "starts_at": starts,
        "ends_at": ends,
        "planned_starts_at": starts,
        "planned_ends_at": ends,
        "delay_minutes": 0,
        "location": None,
        "visibility": "public",
        "status": "scheduled",
        "links": {},
        **more,
    }


ITEMS = [
    item("doors", "10:00"),
    item("group", "17:00", "19:00", location="Main hall"),
    item("dinner", "19:30", "20:30", location="Food table"),
    item("raffle", "21:00"),
    item("gone", "22:00", status="cancelled"),
]
STATUS: dict[str, dict[str, Any] | None] = {
    "screen": {"devices": 8, "online": 7},
    "pizza": {"open_orders": 2, "next_close_at": "2026-11-07T18:30:00Z"},
    "tournament": {"sessions_running": 1, "next_session_at": "2026-11-07T20:00:00Z"},
    "moments": {"on_air": 3, "next_announcement_at": None},
    "notify": {"push_subscriptions": 212, "last_push_at": "2026-11-07T17:55:00Z", "checked_in": 84},
}


def words(reads: Reads, session: Session = OWNER) -> dict[str, tuple[str, str, str]]:
    return {t.title: (t.value, t.line, t.tone) for t in tiles_for(session, reads, NOW, "UTC")}


def test_each_part_says_its_status_in_words() -> None:
    said = words(Reads(ITEMS, STATUS))
    assert said["Screens"] == ("7 of 8", "online · 1 offline", "down")
    # The tone is the tile's dot (sheet 02): green when the part runs, amber when it waits on
    # someone, red when it is down, blue for news.
    assert said["Food"] == ("2 open", "orders · close 18:30", "ok")
    assert said["Tournament"] == ("1 running", "sessions · next at 20:00", "ok")
    assert said["Moments"] == ("3 on air", "no announcement planned", "info")
    assert said["Notifications"] == ("212", "subscribed · 17:55", "ok")
    assert said["Run of show"] == ("On time", "2 items left today", "ok")
    assert said["People"] == ("84 here", "checked in at the door", "ok")


def test_an_order_not_called_in_turns_the_food_tile_amber() -> None:
    waiting = {"id": "o2", "seq": 2, "pizzeria_name": "Pizzeria", "holder_name": None}
    pizza = {
        **(STATUS["pizza"] or {}),
        "not_called_in": [{**waiting, "closed_at": "2026-11-07T18:05:00Z"}],
    }
    assert words(Reads(ITEMS, {**STATUS, "pizza": pizza}))["Food"][2] == "late"


def test_a_part_that_does_not_answer_says_so_and_the_others_still_show() -> None:
    said = words(Reads(None, {**STATUS, "pizza": None, "notify": None}))
    assert said["Food"] == ("No answer", "Open Food to check", "down")
    assert said["Run of show"] == ("No answer", "Open Run of show to check", "down")
    assert said["People"] == ("No answer", "Open People to check", "down")
    assert said["Notifications"][0] == "No answer"
    assert said["Screens"][0] == "7 of 8"


def test_a_late_run_of_show_says_how_late() -> None:
    late = [*ITEMS[:2], item("dinner", "19:45", "20:45", delay_minutes=15), ITEMS[3]]
    assert words(Reads(late, STATUS))["Run of show"] == ("+15 min", "2 items left today", "late")


def test_quiet_parts_say_what_is_not_there() -> None:
    quiet: dict[str, dict[str, Any] | None] = {
        "screen": {"devices": 0, "online": 0},
        "pizza": {"open_orders": 0, "next_close_at": None},
        "tournament": {"sessions_running": 0, "next_session_at": None},
        "moments": {"on_air": 0, "next_announcement_at": "2026-11-08T09:00:00Z"},
        "notify": {"push_subscriptions": 0, "last_push_at": None, "checked_in": 0},
    }
    said = words(Reads([], quiet))
    assert said["Screens"] == ("None", "no screen paired yet", "")
    assert said["Food"] == ("None open", "no food order is open", "")
    assert said["Tournament"] == ("None running", "no session planned", "")
    assert said["Moments"] == ("0 on air", "next announcement Sun 09:00", "")
    assert said["Notifications"] == ("0", "subscribed · no push yet", "")
    assert said["People"] == ("0 here", "checked in at the door", "")
    assert said["Run of show"] == ("Nothing today", "add items to the run of show", "")


def test_a_tile_only_for_a_part_the_session_may_open() -> None:
    crew = Session(
        "u2", "Sami", frozenset({"pizza.order.manage"}), datetime(2030, 1, 1, tzinfo=UTC)
    )
    tiles = tiles_for(crew, Reads(ITEMS, STATUS), NOW, "UTC")
    assert [(t.title, t.href) for t in tiles] == [("Food", "/pizza/crew")]


def test_now_and_next_from_the_run_of_show() -> None:
    now, upcoming = now_and_next(ITEMS, NOW)
    assert [i["id"] for i in now] == ["group"]
    assert [i["id"] for i in upcoming] == ["dinner"]
    # Quiet hours are no item people run, and a cancelled one never runs.
    hush = item("hush", "18:00", "23:00", kind="quiet_hours")
    assert [i["id"] for i in now_and_next([hush, ITEMS[4]], NOW)[0]] == []


def test_a_status_answer_with_wrong_typed_fields_says_no_answer() -> None:
    """parts_api: a part that answers nonsense reads as "No answer", never a 500 (E2)."""
    nonsense: dict[str, dict[str, Any] | None] = {
        **STATUS,
        "screen": {"devices": "n/a", "online": 1},
        "pizza": {"open_orders": 2, "next_close_at": "soon"},
        "tournament": {"sessions_running": 1, "next_session_at": 1900},
        "moments": {"on_air": "three", "next_announcement_at": None},
    }
    said = words(Reads(ITEMS, nonsense))
    for title in ("Screens", "Food", "Tournament", "Moments"):
        assert said[title] == ("No answer", f"Open {title} to check", "down")
    assert said["Notifications"][0] == "212"
    odd = [*ITEMS[:2], item("dinner", "19:30", "20:30", delay_minutes="late")]
    assert words(Reads(odd, STATUS))["Run of show"][0] == "No answer"


def test_the_last_item_still_running_is_not_a_day_done() -> None:
    last = [item("group", "17:00", "19:00")]
    assert words(Reads(last, STATUS))["Run of show"] == ("On time", "last item running", "ok")
    after = datetime(2026, 11, 7, 19, 30, tzinfo=UTC)
    tiles = tiles_for(OWNER, Reads(last, STATUS), after, "UTC")
    shown = next(t for t in tiles if t.title == "Run of show")
    assert (shown.value, shown.line) == ("On time", "the day is done")
