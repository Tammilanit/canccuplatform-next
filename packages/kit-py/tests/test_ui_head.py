"""A page that draws its own title row (#744): admin's homes put their state at the title's end
and no description under it, and the shell keeps the menu's current page."""

from __future__ import annotations

import pytest

from lanstage_kit.ui import shell_page


class Viewer:
    def __init__(self, *rights: str) -> None:
        self.user_name = "Demo Organiser"
        self.rights = frozenset(rights)

    def has(self, right: str) -> bool:
        return right in self.rights


def test_a_page_may_draw_its_own_title_row() -> None:
    """Admin's homes (#744) draw their title with their state at its end, and no description."""
    doc = shell_page(
        "Control center",
        "<p>body</p>",
        current="home",
        session=Viewer("admin.settings.read"),
        own_head='<div class="own"><h1>Control center</h1></div>',
    )
    assert '<div class="own"><h1>Control center</h1></div>' in doc
    assert "lanstage-pagehead" not in doc
    assert 'href="/admin/" aria-current="page"' in doc
    with pytest.raises(ValueError, match="page description required"):
        shell_page("Control center", "", session=Viewer("admin.settings.read"))
