"""The Fixes page as frame 07 A draws it (#1304): the rules as full-width rows, each with its
switch at the left, and the log's chips and result words; an incident whose auto-fix gave up
says so beside its state (frame 07 C)."""

from __future__ import annotations

import re
from dataclasses import replace
from datetime import UTC, datetime

from lanstage_kit.page_check import page_problems

from lanstage_admin.alert_detail_views import _timeline, heading
from lanstage_admin.alert_rules import Incident
from lanstage_admin.fix_guard import LiveWork
from lanstage_admin.fix_store import FixRow
from lanstage_admin.fix_views import fixes_view, log_lines, restart_dialog

AT = datetime(2026, 12, 21, 9, 2, tzinfo=UTC)
ON = {"reload_stuck_screen": True, "reconnect_bot": False}


def rows_of(html: str) -> list[str]:
    return re.findall(r'<li class="lanstage-card lanstage-rule-row">(.*?)</li>', html, re.S)


def test_each_rule_is_one_row_with_its_switch_first_and_its_default_at_the_right() -> None:
    html = fixes_view(ON, {"bot": True, "notify": False}, [], "all", {})
    reload, reconnect, restart = rows_of(html)
    assert reload.index('role="switch"') < reload.index("Reload a stuck screen")
    assert 'aria-checked="true"' in reload and "every event" in reload
    assert "On by default" in reload and "When a screen is online" in reload
    assert "Wait 5 min between tries" in reload
    assert 'aria-checked="false"' in reconnect and "On by default" in reconnect
    assert 'name="on" value="1"' in reconnect  # the switch turns it back on
    assert "per part" in restart and "Off by default" in restart
    assert "lanstage-switch-look--on" in restart  # on for one part: the bot
    assert 'role="switch"' not in restart  # it leads to the parts' own switches
    assert "Turn off" not in html and "Turn on" not in html and ">On<" not in html
    note = html[html.index("lanstage-rule-rows") :]
    assert (
        "turned on per part, from its card in" in note and "Never while its alert is muted." in note
    )


def test_the_restart_rule_s_switch_is_off_while_no_part_has_it_on() -> None:
    restart = rows_of(fixes_view(ON, {"bot": False}, [], "all", {}))[2]
    assert "lanstage-switch-look--on" not in restart and 'href="/admin/stack"' in restart


def test_the_log_s_chips_start_with_the_last_24_hours_selected() -> None:
    html = fixes_view(ON, {}, [], "all", {})
    chips = re.findall(r'<a class="lanstage-chip"[^>]*>([^<]*)</a>', html)
    assert chips == ["Last 24 h", "Automatic", "By people", "Gave up"]
    assert re.search(r'show=all" aria-current="true">Last 24 h<', html)


def test_a_fix_s_result_reads_as_what_happened() -> None:
    def row(result: str, detail: str, rule: str | None = None) -> tuple[str, FixRow]:
        user = None if rule else "u1"
        return "", FixRow("f", AT, "part:notify", "notify", "restart", result, rule, user, detail)

    rows = [
        row("done", "back in 14 s"),
        row("failed", "token refused", "reconnect_bot"),
        row("gave_up", "after 3 tries", "reconnect_bot"),
        row("blocked", "takeover on", "restart_down_part"),
        row("running", ""),
    ]
    html = fixes_view(ON, {}, rows, "all", {"u1": "Player One"})
    for said in (
        ">Back in 14 s<",
        ">Token refused<",
        ">Gave up after 3 tries<",
        ">Waited: takeover on<",
        ">Running<",
    ):
        assert said in html
    assert "Done:" not in html and "Player One" in html
    # A phone keeps the time, the subject and the result; the action and who ran it go under the
    # subject.
    assert html.count('<th class="lanstage-hide-phone">') == 2
    assert '<span class="lanstage-table__sub">Restart · Player One</span>' in html


def test_an_open_incident_whose_auto_fix_gave_up_says_so_beside_its_state() -> None:
    timeline = [
        {"at": AT.isoformat(), "what": "opened"},
        {"at": AT.isoformat(), "what": "fix_gave_up", "fix": "after 3 tries"},
    ]
    inc = Incident("inc1", "bot", "bot_offline", "down", "Discord bot", "event", AT)
    assert "Fix gave up" not in heading(inc, AT, "UTC", {})
    gave_up = replace(inc, timeline=tuple(timeline))
    assert "Fix gave up" in heading(gave_up, AT, "UTC", {})
    assert "Fix gave up" not in heading(replace(gave_up, closed_at=AT), AT, "UTC", {})


def test_a_fix_s_detail_and_its_note_read_as_two_sentences() -> None:
    """Frame 07 C: "after 3 tries. No more tries until it is back.", never run together."""
    entry = {"at": AT.isoformat(), "what": "fix_gave_up", "fix": "after 3 tries"}
    inc = Incident(
        "inc1", "bot", "bot_offline", "down", "Discord bot", "event", AT, timeline=(entry,)
    )
    assert "after 3 tries. No more tries until it is back." in _timeline(inc, "UTC", {})
    ended = {**entry, "fix": "Restart: failed."}
    shown = _timeline(replace(inc, timeline=(ended,)), "UTC", {})
    assert "Restart: failed. No more tries" in shown


def test_the_restart_dialog_and_the_log_say_recorded_not_audited() -> None:
    """#1675: what the crew reads says the fix is recorded with their name, never "audited"."""

    def inner(html: str) -> list[str]:
        return [p for p in page_problems(html) if p.startswith("inner word")]

    dialog = restart_dialog("bot", [])
    assert inner(dialog) == []
    assert "Recorded with your name and the live events it touched." in dialog
    log = fixes_view(ON, {"bot": True}, [], "all", {})
    assert inner(log) == []
    assert "Reading a part's lines is recorded too, but is not a fix." in log


def test_the_restart_dialog_log_and_rules_name_no_code_and_no_sidecar() -> None:
    """#1698: the restart's sheet, a part's lines and the fixes page say what happens, without a
    brief's decision code ("(E8)") or the ops sidecar the restart runs through."""

    def inner(html: str) -> list[str]:
        return [p for p in page_problems(html) if p.startswith("inner word")]

    live = [LiveWork("t1", "Demo Event", ("the tournament",))]
    dialog = restart_dialog("agenda", live)
    assert inner(dialog) == []
    assert "<p>An automatic restart waits while any of these runs.</p>" in dialog
    assert "Recorded with your name and the live events it touched." in dialog
    assert inner(log_lines("agenda", [{"at": "2026-12-28T15:01:02Z", "text": "ok"}])) == []
    assert inner(fixes_view(ON, {"bot": True}, [], "all", {})) == []
