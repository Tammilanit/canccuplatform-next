"""One incident's words in Discord (#1303): the view the events fold into, and the embed, the
reminder and the digest the bot and the webhook fallback both send."""

from __future__ import annotations

from lanstage_kit.alert_message import BACK, DOWN, SLOW, digest, embed, merge, reminder

OPENED = {
    "id": "inc1",
    "kind": "screen_dark",
    "subject": "screen:dev1",
    "state": "down",
    "title": "Screen dev1 in Lobby is dark",
    "audience": "event",
    "since": "2026-12-21T21:29:00+00:00",
    "deliver": True,
}
SINCE = "<t:1797888540:t>"


def test_an_opened_incident_is_down_since_and_not_acked() -> None:
    view = merge(None, "admin.alert.opened", OPENED)
    shown = embed(view)
    assert shown["title"] == "Screen dev1 in Lobby is dark" and shown["color"] == DOWN
    assert shown["description"].startswith(f"Down since {SINCE} (<t:1797888540:R>).")
    assert "Not acked yet." in shown["description"]
    assert shown["fields"] == [
        {"name": "Since", "value": SINCE, "inline": True},
        {"name": "State", "value": "Down, not acked", "inline": True},
    ]


def test_the_ack_its_note_and_a_mute_show_in_place() -> None:
    view = merge(None, "admin.alert.opened", OPENED)
    view = merge(view, "admin.alert.acked", {"id": "inc1", "note": "Going to the PC"})
    view = merge(view, "admin.alert.muted", {"id": "inc1", "until": "2026-12-21T22:29:00+00:00"})
    text = embed(view)["description"]
    assert "Someone is on it: “Going to the PC”." in text
    assert "Muted until <t:1797892140:t>." in text
    assert embed(view)["fields"][1]["value"] == "Down, acked"


def test_a_mute_that_ends_on_its_own_no_longer_shows() -> None:
    view = merge(None, "admin.alert.opened", OPENED)
    view = merge(view, "admin.alert.muted", {"id": "inc1", "until": "2026-12-21T22:29:00+00:00"})
    view = merge(view, "admin.alert.reminded", OPENED | {"number": 1, "mute_ended": True})
    assert "Muted until" not in embed(view)["description"]


def test_the_ack_names_who_acked_while_open_and_once_back() -> None:
    acked = {"id": "inc1", "actor_user_id": "u_two", "note": "Going to the PC"}
    view = merge(merge(None, "admin.alert.opened", OPENED), "admin.alert.acked", acked)
    assert view["acked_by"] == "u_two"
    assert "<@901> is on it: “Going to the PC”." in embed(view, acker="<@901>")["description"]
    view = merge(view, "admin.alert.recovered", {"id": "inc1", "down_seconds": 720})
    back = embed(view, acker="<@901>")["description"]
    assert back == "Back after 12 min. Nothing more to do.\nAcked by <@901>."
    assert embed(view)["description"] == "Back after 12 min. Nothing more to do."


def test_slow_then_back_after_minutes() -> None:
    view = merge(None, "admin.alert.opened", OPENED | {"state": "slow"})
    assert embed(view)["color"] == SLOW
    view = merge(
        view, "admin.alert.recovered", {"id": "inc1", "state": "slow", "down_seconds": 720}
    )
    shown = embed(view)
    assert (
        shown["color"] == BACK and shown["description"] == "Back after 12 min. Nothing more to do."
    )
    assert shown["fields"][1]["value"] == "Back"


def test_a_joined_incident_says_where_it_went_and_keeps_its_state() -> None:
    view = merge(None, "admin.alert.opened", OPENED)
    view = merge(view, "admin.alert.changed", {"id": "inc1", "state": "joined", "joined": "zone:a"})
    assert view["state"] == "down" and view["closed"] == "joined"
    assert embed(view)["description"].startswith("Now part of a larger incident")


def test_an_event_without_since_keeps_the_one_seen_first() -> None:
    view = merge(None, "admin.alert.acked", {"id": "inc1", "title": "T", "state": "down"})
    assert "since" not in view and embed(view)["description"].startswith("Down.")
    view = merge(view, "admin.alert.reminded", OPENED | {"since": "2026-12-21T23:00:00+00:00"})
    view = merge(view, "admin.alert.reminded", OPENED)
    assert view["since"] == "2026-12-21T23:00:00+00:00"


def test_reminders_and_the_digest() -> None:
    said = reminder(OPENED | {"number": 2})
    assert said == f"Reminder: still down, since {SINCE} (<t:1797888540:R>). Nobody has acked yet."
    assert reminder(OPENED | {"mute_ended": True}) == "The mute has ended and it is still down."
    assert digest(1)["description"].startswith("1 more alert in the last 10 min")
    assert digest(3)["description"].startswith("3 more alerts")
