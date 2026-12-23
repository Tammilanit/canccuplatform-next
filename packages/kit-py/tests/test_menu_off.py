"""The menu without the parts switched off for the event (#745)."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime

from lanstage_kit.ui import EventInfo, bar_for, menu_for, modules_off, shell_page

EVENT = EventInfo(name="Demo Event", status="live", time_zone="UTC")
NOW = datetime(2026, 3, 14, 18, 42, tzinfo=UTC)


class Viewer:
    def __init__(self, *rights: str, name: str = "Demo Organiser") -> None:
        self.user_name = name
        self.rights = frozenset(rights)

    def has(self, right: str) -> bool:
        return right in self.rights


def test_a_part_switched_off_leaves_the_menu_and_the_bar() -> None:
    """#745: a part whose `<module>.enabled` flag is off is gone from the menu and the bottom bar;
    the item's `module` names the part (Food is `pizza`), and the event carries the parts off."""
    every = Viewer("agenda.items.write", "notify.topics.write", "screen.devices.read")
    off = ("notify", "screen")
    assert [b["id"] for b in bar_for(every, off=off)] == ["agenda", "quick_add"]
    food = Viewer("pizza.order.manage", "moments.announce")
    ids = [i["id"] for g in menu_for(food, off=("pizza",)) for i in g["items"]]
    # Settings is no part's own page: it lists the settings the person may see (#746).
    assert ids == ["desk", "announce", "settings"]
    doc = shell_page(
        "x", "", description_html="d", session=every, event=replace(EVENT, off=off), now=NOW
    )
    assert "/notify/admin/topics" not in doc and "/admin/screen/" not in doc
    assert 'href="/agenda/"' in doc


def test_modules_off_reads_the_enabled_flags() -> None:
    flags = {"pizza.enabled": False, "screen.enabled": True, "screen.photos": False}
    assert modules_off(flags) == ("pizza",)
    assert modules_off({}) == ()
