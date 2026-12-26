"""The person's look on organiser pages (#1600): the session carries it, the shell writes it on
the root element before the first paint, and a change drops the cached sessions."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from lanstage_kit import RightsChecker
from lanstage_kit.bus import Event
from lanstage_kit.ui import shell_page

from .conftest import FakeAdmin, json_response


class Viewer:
    def __init__(self, look: str | None = None) -> None:
        self.user_name = "Demo Organiser"
        self.rights = frozenset({"admin.settings.read"})
        self.look = look

    def has(self, right: str) -> bool:
        return right in self.rights


def body(look: object) -> dict[str, object]:
    expires = (datetime.now(UTC) + timedelta(hours=1)).isoformat()
    return {"user": {"id": "u1", "name": "A"}, "rights": [], "expires_at": expires, "look": look}


@pytest.mark.parametrize(
    ("given", "seen"),
    [("light", "light"), ("device", "device"), (None, None), ("sepia", None), (3, None)],
)
async def test_the_session_carries_a_known_look_only(
    admin: FakeAdmin, given: object, seen: str | None
) -> None:
    admin.handler = lambda r: json_response(200, body(given))
    assert (await RightsChecker(admin.client()).session("lanstage_session=s1")).look == seen


async def test_a_look_change_drops_the_persons_cached_sessions(admin: FakeAdmin) -> None:
    rights = RightsChecker(admin.client())
    admin.handler = lambda r: json_response(200, body("dark"))
    await rights.session("lanstage_session=s1")
    admin.handler = lambda r: json_response(200, body("contrast"))
    assert (await rights.session("lanstage_session=s1")).look == "dark"
    changed = {"user_id": "u1", "look": "contrast"}
    await rights.handle_event(
        Event("l1", "admin.look.changed", 1, "2026-01-01T12:00:00Z", "admin", changed)
    )
    assert (await rights.session("lanstage_session=s1")).look == "contrast"


def test_the_shell_writes_the_look_on_the_root() -> None:
    doc = shell_page("Run of show", "<p>b</p>", session=Viewer("light"), description_html="x")
    assert '<html lang="en" data-lanstage-look="light">' in doc
    console = shell_page(
        "Stack health", "<p>b</p>", session=Viewer("contrast"), description_html="x", platform=True
    )
    assert 'data-lanstage-look="contrast"' in console


def test_nobodys_pages_change_before_they_choose() -> None:
    for session in (Viewer(), Viewer("bogus"), None):
        doc = shell_page("Run of show", "<p>b</p>", session=session, description_html="x")
        assert '<html lang="en">' in doc


def test_the_hubs_surface_never_takes_a_look() -> None:
    from lanstage_kit.ui import document

    assert '<html lang="en">' in document("Now", "<p>b</p>", surface="hub", look="light")
    assert 'data-lanstage-look="light"' in document("Run of show", "<p>b</p>", look="light")
