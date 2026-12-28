"""The Event page's language and look (#748; the admin control room brief, sheet 07, D4): the
language is admin's setting, saved through admin's settings; the look is theming's, shown with a
way to the Theme studio. And every form keeps what was typed when someone saved meanwhile (E3)."""

from __future__ import annotations

import re

import pytest
from conftest import World, owner_and_member
from lanstage_kit import tenant_scope
from test_event_followups import EMPTY_TENANT, reader
from test_event_page import event_page, section

from lanstage_admin.declarations import Setting
from lanstage_admin.event_language import Language
from lanstage_admin.event_views import event_view
from lanstage_admin.event_widgets import EventData

ORIGIN = {"origin": "https://admin.example.test"}


async def owner(world: World, caplog: pytest.LogCaptureFixture) -> object:
    session, _ = await owner_and_member(world, caplog)
    return world.browser(session)


async def stored_language(world: World) -> tuple[int, object]:
    with tenant_scope("demo"):
        version, values = await world.service.store.get_settings("admin")
    return version, values.get("language")


async def test_the_language_is_a_dropdown_of_the_declared_languages(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    language = section(await event_page(world, caplog), "language")
    assert re.search(
        r'<select class="lanstage-input" id=lanstage-field-language name=language', language
    )
    assert '<option value="en" selected>English</option>' in language
    assert '<option value="fi">Finnish</option>' in language
    assert 'name="settings_version" value="0"' in language
    assert 'action="/admin/event/language"' in language
    # Organiser pages stay English (D14): the setting says what it changes (#1672).
    assert (
        "The language of the visitors&#x27; pages, the screens and the bot&#x27;s messages. "
        "Organiser pages are in English." in language
    )


async def test_the_look_shows_the_logo_large_the_theme_s_name_and_colours(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    look = section(await event_page(world, caplog), "look")
    assert (
        '<img class="lanstage-look__logo" src="/theming/logo" alt="The event&#x27;s logo">' in look
    )
    assert "Theme: Level up" in look
    # The brand's two colours first, then the grounds, which a dark card nearly hides.
    swatches = re.findall(r'lanstage-look__swatch".*?fill="(#\w+)"', look)
    assert swatches == ["#3ddcff", "#b98cff", "#161a2e", "#0b0d1a"]
    assert "Primary #3ddcff" in look and "Background #0b0d1a" in look
    assert 'href="/theming/studio/">Open Theme studio' in look


async def test_the_look_reads_theming_as_the_person_on_the_event_s_hostname(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    await event_page(world, caplog)
    read = world.theming.seen[-1]
    assert str(read.url) == "http://theming/api/theming/current"
    assert read.headers["host"] == "admin.example.test"
    assert "lanstage_session=" in read.headers["cookie"]


async def test_without_theming_s_answer_the_look_keeps_the_logo_and_the_way_to_the_studio(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    world.theming.down = True
    look = section(await event_page(world, caplog), "look")
    assert "The theme didn&#x27;t answer" in look
    assert 'src="/theming/logo"' in look and "Open Theme studio" in look
    assert "lanstage-look__swatch" not in look


async def test_a_theme_without_a_name_is_called_the_event_s_own(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    del world.theming.current["name"]
    look = section(await event_page(world, caplog), "look")
    assert "Theme: the event&#x27;s own" in look
    assert len(re.findall('class="lanstage-look__swatch"', look)) == 4


def test_before_a_theme_is_published_the_look_names_the_platform_s_default() -> None:
    colours = {"background": "#0f172a", "primary": "#3b82f6", "accent": "not a colour"}
    data = EventData(theme={"revision": 0, "tokens": {"colors": colours}})
    look = section(event_view(reader(), data), "look")
    assert "Theme: the platform&#x27;s default" in look
    # Only what is a colour is drawn: theming's answer goes into an attribute.
    assert re.findall(r'fill="([^"]*)"', look) == ["#3b82f6", "#0f172a"]


async def test_saving_the_language_stores_admin_s_setting_and_nothing_else(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    r = await browser.post(  # type: ignore[attr-defined]
        "/admin/event/language", data={"settings_version": "0", "language": "fi"}, headers=ORIGIN
    )
    assert r.status_code == 303 and r.headers["location"] == "/admin/event?saved=language#language"
    assert await stored_language(world) == (1, "fi")
    assert not [q for q in world.tenants.seen if q.method == "PATCH"]


async def test_a_language_outside_the_list_is_refused_in_the_section(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    r = await browser.post(  # type: ignore[attr-defined]
        "/admin/event/language", data={"settings_version": "0", "language": "xx"}, headers=ORIGIN
    )
    assert r.status_code == 400 and "Not saved" in section(r.text, "language")
    assert await stored_language(world) == (0, None)


async def test_a_language_conflict_keeps_what_was_typed_and_says_what_is_saved_now(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    with tenant_scope("demo"):  # another organiser saved English meanwhile
        await world.service.store.put_settings("admin", 0, {"language": "en"})
    r = await browser.post(  # type: ignore[attr-defined]
        "/admin/event/language", data={"settings_version": "0", "language": "fi"}, headers=ORIGIN
    )
    assert r.status_code == 409
    language = section(r.text, "language")
    assert '<option value="fi" selected>Finnish</option>' in language
    assert "changed this meanwhile" in language and "Now: language English." in language
    assert 'name="settings_version" value="1"' in language
    assert await stored_language(world) == (1, "en")


def test_without_the_right_to_save_the_language_is_said_in_words() -> None:
    setting = Setting("language", "string", "Language", "en", ("en", "fi"))
    data = EventData(tenant=EMPTY_TENANT, language=Language(2, "fi", setting))
    language = section(event_view(reader(), data), "language")
    assert "<dd>Finnish</dd>" in language and "<form" not in language


async def test_a_venue_conflict_keeps_what_was_typed(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    world.tenants.venue_info["revision"] = 3  # someone saved the venue meanwhile
    r = await browser.post(  # type: ignore[attr-defined]
        "/admin/event/venue",
        data={
            "revision": "2",
            "address": "2 Demo Road",
            "house_rules": "No glass.",
            "wifi_0_ssid": "Demo-Guest",
            "wifi_0_password": "",
            "wifi_0_visibility": "public",
            "wifi_0_note": "",
        },
        headers=ORIGIN,
    )
    assert r.status_code == 409
    venue = section(r.text, "venue")
    assert "changed this meanwhile" in venue
    assert 'name="address" value="2 Demo Road"' in venue and "No glass." in venue
    assert 'name="revision" value="3"' in venue


async def test_an_access_conflict_keeps_the_choices_as_typed(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    world.tenants.revision = 4  # someone saved meanwhile
    r = await browser.post(  # type: ignore[attr-defined]
        "/admin/access", data={"revision": "3", "admin_access": "restricted"}, headers=ORIGIN
    )
    assert r.status_code == 409
    access = section(r.text, "access")
    assert "changed this meanwhile" in access
    assert re.search(r'name=admin_access value="restricted" checked', access)
    assert 'name="revision" value="4"' in access
