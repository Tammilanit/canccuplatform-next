"""Admin's pages in packages/ui's organiser shell (docs/design/mockups.html, sheets 2 and 4)."""

from __future__ import annotations

import re
from datetime import timedelta

import httpx
import pytest
from conftest import START, World, owner_and_member
from lanstage_kit import tenant_scope
from test_superadmin_sign_in import on_super, superadmin_session

from lanstage_admin.health import Check, Part

TROUBLE = Check(
    START,
    (
        Part("admin", "ok", "v1", answer_ms=3),
        Part("notify", "down", down_since=START - timedelta(minutes=3)),
        Part("screen", "degraded", "v1", "valkey: slow", answer_ms=41),
        Part("screen-render", "ok", "v1", answer_ms=41),
    ),
)


async def stack(world: World, query: str = "") -> httpx.Response:
    """Stack health, where every part shows by name (#1302: an event's crew sees one word)."""
    session = await superadmin_session(world)
    async with on_super(world, session) as browser:
        return await browser.get(f"/admin/stack{query}")


async def test_pages_are_in_the_shell_with_the_event_and_menu(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    r = await world.browser(owner).get("/admin/settings")
    assert '<meta name="viewport"' in r.text and 'href="/admin/static/ui.css"' in r.text
    assert '<span class="lanstage-header__title">Demo Event</span>' in r.text
    assert 'href="/admin/settings" aria-current="page"' in r.text
    # Parts by name, not by module id (UX audit A2).
    assert ">General</p>" in r.text and ">Run of show</p>" in r.text and ">admin<" not in r.text
    assert (await world.client.get("/admin/static/ui.css")).text.startswith("/* @lanstage/ui")


async def test_a_draft_event_s_header_names_it_to_its_organiser(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    world.event["status"] = "draft"
    owner, _ = await owner_and_member(world, caplog)
    r = await world.browser(owner).get("/admin/settings")
    assert '<span class="lanstage-header__title">Demo Event</span>' in r.text


async def test_settings_fields_have_units_and_hints(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    r = await world.browser(owner).get("/admin/settings/screen")
    assert '<span class="lanstage-inputgroup__add">seconds</span>' in r.text
    assert "From 5 to 60." in r.text and ">High contrast</option>" in r.text
    assert 'class="lanstage-crumb" href="/admin/settings"' in r.text


async def test_health_names_every_part_with_a_badge(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    r = await stack(world)
    assert "<b>Admin</b>" in r.text
    assert re.search(r'lanstage-badge--ok" tabindex="0" aria-describedby="[^"]+">OK</span>', r.text)


async def test_food_s_settings_open_in_food_s_own_settings_tab(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    # The admin control room's direction B (#747): Food's settings live in Food → Settings, and
    # the old address opens it; admin's list still leads there.
    owner, _ = await owner_and_member(world, caplog)
    r = await world.browser(owner).get("/admin/settings/pizza")
    assert r.status_code == 303 and r.headers["location"] == "/pizza/crew/settings"
    listed = (await world.browser(owner).get("/admin/settings")).text
    assert 'href="/pizza/crew/settings"' in listed
    assert 'href="/admin/settings/pizza"' not in listed
    assert 'href="/admin/settings/screen"' in listed


async def test_an_unknown_settings_page_is_not_found_in_words(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    r = await world.browser(owner).get("/admin/settings/nope")
    assert r.status_code == 404 and 'lanstage-error__title">Not found' in r.text
    assert "unknown module" not in r.text


async def test_settings_rows_glance_and_last_changes(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    olli = next(u.id for u, _ in await world.store.list_users() if u.name == "Olli")
    with tenant_scope("demo"):
        await world.service.put_settings("admin", 0, {"timezone": "UTC", "language": "fi"}, olli)
    r = await world.browser(owner).get("/admin/settings")
    # A short summary and the values at a glance, not every label or a count (sheet 2).
    assert ">Time zone, language</p>" in r.text
    # Screens' in words, not the setting's inner name (#1698).
    assert ">When a screen shows as offline, web pages, the ticker</p>" in r.text
    assert (
        "Europe/Helsinki · Finnish" in r.text and "today " in r.text and "never changed" in r.text
    )
    assert "Last changes" in r.text
    assert "<b>Olli</b> set General → Language to Finnish" in r.text


async def test_last_changes_name_settings_in_words_never_by_key(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    # The demo profile's load records these: an undeclared module and key, and declared ones.
    owner, _ = await owner_and_member(world, caplog)
    olli = next(u.id for u, _ in await world.store.list_users() if u.name == "Olli")
    with tenant_scope("demo"):
        await world.service.put_settings("moments", 0, {"ordering_open": False}, olli)
        await world.service.put_settings("screen", 0, {"rotation_seconds": 15}, olli)
        await world.service.put_settings(
            "screen", 1, {"rotation_seconds": 15, "offline_after_seconds": 45}, olli
        )
        await world.service.put_settings("agenda", 0, {"reminder_leads_minutes": [30, 10]}, olli)
    text = (await world.browser(owner).get("/admin/settings")).text
    assert "turned off Moments → Ordering open" in text
    assert "set Screens → Rotation to 15 s" in text
    assert "set Screens → Mark offline after to 45 s" in text
    assert "set Run of show → Reminder lead times to 30, 10 min" in text
    assert "ordering_open" not in text and "rotation_seconds" not in text
    assert "→ moments" not in text


async def test_health_has_no_empty_message_column(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    r = await stack(world)
    assert "What it says" not in r.text


async def test_health_counts_parts_and_says_when_it_last_checked(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    world.watch.latest = TROUBLE
    text = (await stack(world)).text
    # plan-stack-health callout 1: one summary line, which says when platform alerts go out.
    assert '<span data-lanstage-live="last-check">4 parts · 2 ok · 1 slow · 1 down' in text
    assert "no event live · alerts off</span>" in text
    # health.js follows the checks by swapping only these, never by reloading the page.
    assert '<section data-lanstage-live="parts">' in text
    assert '<section data-lanstage-live="needs">' in text
    assert '<script src="/admin/static/health.js" defer></script>' in text
    assert 'href="/admin/stack?check=now"' in text


async def test_health_says_what_each_part_does_and_how_fast_it_answered(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    world.watch.latest = TROUBLE
    text = (await stack(world)).text
    assert "<b>Screen rendering</b>" in text and "Turns decks into slides" in text
    assert "<b>Admin</b>" in text and "Sign-in, settings, people" in text
    assert "answers in 3 ms" in text
    # A part that does not answer says so once, with since when (look round 2, item 3).
    parts = text[text.index('<section data-lanstage-live="parts">') :]
    assert parts.lower().count("no answer") == 1 and "No answer since" in parts
    # By name: trouble shows on its card and never moves it (plan-stack-health).
    assert (
        text.index("<b>Admin</b>")
        < text.index("<b>Notifications</b>")
        < text.index("<b>Screens</b>")
    )


async def test_a_part_in_trouble_says_what_it_means_and_offers_a_way_on(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    world.watch.latest = TROUBLE
    text = (await stack(world)).text
    assert "No answer since 11:57. Messages wait and go out when it is back." in text
    # Keyed by part, so an open one stays open when health.js swaps the table.
    way = (
        '<details class="lanstage-way" data-lanstage-part="notify"><summary>What to check</summary>'
    )
    assert way in text
    assert "<code>notify</code>" in text
    assert "valkey: slow" in text
    # The ways on read as Health Now's, "Open … &rsaquo;", not as underlined links.
    assert (
        '<a class="lanstage-row-way" href="/admin/screen/devices">Open devices &rsaquo;</a>' in text
    )


async def test_the_bot_is_discord_and_says_what_its_trouble_means(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    world.watch.latest = Check(
        START, (Part("bot", "down", down_since=START - timedelta(minutes=3)),)
    )
    text = (await stack(world)).text
    assert "<b>Discord</b>" in text and "The Discord bot and its servers" in text
    assert "Discord commands and posts wait; screens and pages keep working." in text


async def test_check_now_checks_again(world: World, caplog: pytest.LogCaptureFixture) -> None:
    world.watch.latest = TROUBLE
    r = await stack(world, "?check=now")
    # Sent on to the plain page, so a reload or health.js never checks again by itself.
    assert r.status_code == 303 and r.headers["location"] == "/admin/stack"
    assert world.watch.latest is not TROUBLE
    text = (await stack(world)).text
    assert "<b>Notifications</b>" not in text


async def test_the_menu_says_when_health_needs_a_look(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    world.watch.latest = TROUBLE
    text = (await world.browser(owner).get("/admin/settings")).text
    assert 'Health<span class="lanstage-badge lanstage-badge--down">1 down, 1 slow</span>' in text
    world.watch.latest = Check(START, (Part("admin", "ok"),))
    text = (await world.browser(owner).get("/admin/settings")).text
    assert "Health</a>" in text
