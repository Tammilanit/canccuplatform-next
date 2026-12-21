"""The superadmin console's shell (plan-stack-health A and C): the platform's header, menu and bar,
in the platform's own colours, never an event's."""

from __future__ import annotations

from datetime import UTC, datetime

from lanstage_kit.ui import shell_page

NOW = datetime(2026, 11, 10, 21, 40, tzinfo=UTC)


class Superadmin:
    """A platform session: no event rights at all."""

    user_name = "Demo Superadmin"

    def has(self, right: str) -> bool:
        return False


def console(**kw: object) -> str:
    return shell_page(
        "Stack health",
        "<p>parts</p>",
        description_html="d",
        session=Superadmin(),
        current="stack",
        css=["/admin/static/ui.css"],
        platform=True,
        now=NOW,
        **kw,  # type: ignore[arg-type]
    )


def test_the_console_s_header_names_the_platform_not_an_event() -> None:
    doc = console()
    assert '<span class="lanstage-header__pill">Platform</span>' in doc
    assert "Superadmin console" in doc and "Tailscale only" in doc
    assert ">21:40<small>UTC</small></time>" in doc
    assert 'lanstage-header__title">Event<' not in doc


def test_the_console_s_menu_and_bar_lead_to_stack_health() -> None:
    doc = console()
    assert '<p class="lanstage-overline lanstage-menu__label">Platform</p>' in doc
    assert 'href="/admin/stack" aria-current="page">' in doc
    assert doc.count('href="/admin/stack" aria-current="page">') == 2  # the menu and the bar
    assert '<span class="lanstage-i lanstage-i--pulse" aria-hidden="true"></span>Stack<' in doc
    assert doc.count('href="/admin/fixes"') == 2  # Fixes (#1304), beside it in both
    assert 'popovertarget="lanstage-menu"' in doc and "Demo Superadmin" in doc
    assert '<form method="post" action="/admin/sign-out">' in doc
    # No event menu: a platform session holds no event rights, and no Quick add.
    assert "Quick add" not in doc and "/admin/health-view" not in doc


def test_the_console_wears_the_platform_s_colours_not_an_event_s() -> None:
    doc = console()
    assert "lanstage-surface--platform" in doc
    # The superadmin hostname has no event, so no theme's tokens: ui.css's platform colours.
    assert "/theming/current/" not in doc
    assert '<link rel="stylesheet" href="/admin/static/ui.css">' in doc
