"""The superadmin console's shell (plan-stack-health A and C): the platform's header, menu and bar,
in the platform's own colours, never an event's."""

from __future__ import annotations

from datetime import UTC, datetime

from lanstage_kit.ui import front_page, shell_page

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


def test_a_page_on_a_hostname_no_event_claims_links_no_event_tokens() -> None:
    # They answer 404 there (contracts/theming.md, The current tokens, for pages; #1713).
    for doc in (
        front_page("Sign in", "", css=["/ui/ui.css"], theme=False),
        shell_page("Discord", "<p>x</p>", css=["/ui/ui.css"], plain=True, theme=False),
    ):
        assert "/theming/current/" not in doc and '<link rel="stylesheet" href="/ui/ui.css">' in doc


class EventAdmin:
    """An event's session that says it is the superadmin's (#744): the room for #52's support
    window, where a superadmin acts in an event."""

    user_name = "Demo Superadmin"
    superadmin = True

    def has(self, right: str) -> bool:
        return right == "admin.settings.read"


def event_page(session: object, href: str | None) -> str:
    return shell_page(
        "Control center",
        "<p>tiles</p>",
        description_html="d",
        session=session,  # type: ignore[arg-type]
        current="home",
        now=NOW,
        platform_href=href,
    )


def test_an_events_header_has_the_superadmins_place_for_a_superadmin_only() -> None:
    stack = "https://superadmin.example.test/admin/stack"
    doc = event_page(EventAdmin(), stack)
    header = doc.split('<header class="lanstage-header">')[1].split("</header>")[0]
    assert f'<a class="lanstage-header__pill" href="{stack}">' in header and "Platform" in header
    assert "data-lanstage-event-switch" in header  # where the event switcher goes (#150)
    plain = EventAdmin()
    plain.superadmin = False
    assert "lanstage-header__pill" not in event_page(plain, stack)
    assert "lanstage-header__pill" not in event_page(EventAdmin(), None)


def test_the_superadmin_hostnames_front_door_says_what_it_is_for() -> None:
    """#1589: the platform's sign-in names platform administration, not the event's crew, and is
    marked so its card follows the name on a phone (ui.css, `lanstage-front--platform`)."""
    page = front_page("Superadmin sign-in", "<h1>Superadmin sign-in</h1>", platform=True)
    assert '<p class="lanstage-poster__meta">Platform administration</p>' in page
    assert "Organisers and crew" not in page
    assert '<div class="lanstage-front lanstage-front--platform">' in page
    organisers = front_page("Sign in", "<h1>Sign in</h1>")
    assert "Organisers and crew sign in here" in organisers
    assert "lanstage-front--platform" not in organisers
