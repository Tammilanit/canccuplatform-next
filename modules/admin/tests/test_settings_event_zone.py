"""Settings' time zone is the event's own (#891): the form, the settings answer and the profile
show the event record's `time_zone` (tenants), and saving a zone changes that record through
the tenants API as the person, so every module's `TenantContext.time_zone` follows. Admin keeps
no copy of its own."""

from __future__ import annotations

import io
import json
import zipfile
from typing import Any

import httpx
import pytest
import yaml
from conftest import SERVICE_KEY, World, owner_and_member
from lanstage_kit import ServiceIdentity, tenant_scope

ORIGIN = {"origin": "https://admin.example.test"}
HELSINKI = '<option value="Europe/Helsinki" selected>'


async def owner(world: World, caplog: pytest.LogCaptureFixture) -> httpx.AsyncClient:
    session, _ = await owner_and_member(world, caplog)
    return world.browser(session)


def patches(world: World) -> list[Any]:
    return [json.loads(r.content) for r in world.tenants.seen if r.method == "PATCH"]


async def stored(world: World) -> dict[str, Any]:
    with tenant_scope("demo"):
        return (await world.service.store.get_settings("admin"))[1]


async def test_the_form_shows_the_event_records_zone_not_an_old_copy(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    # A copy saved before #891 says UTC; the event record says Helsinki, and wins.
    with tenant_scope("demo"):
        await world.service.store.put_settings("admin", 0, {"timezone": "UTC", "language": "en"})
    browser = await owner(world, caplog)
    page = await browser.get("/admin/settings/admin")
    assert page.status_code == 200 and HELSINKI in page.text


async def test_saving_a_zone_changes_the_event_record_and_keeps_no_copy(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    r = await browser.post(
        "/admin/settings/admin",
        data={"settings_version": "0", "timezone": "Europe/Stockholm", "language": "fi"},
        headers=ORIGIN,
    )
    assert r.status_code == 303, r.text
    assert patches(world) == [{"time_zone": "Europe/Stockholm", "revision": 3}]
    assert world.tenants.event["time_zone"] == "Europe/Stockholm"
    assert await stored(world) == {"language": "fi"}
    page = await browser.get("/admin/settings/admin")
    assert '<option value="Europe/Stockholm" selected>' in page.text


async def test_an_unchanged_zone_sends_tenants_nothing(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    r = await browser.post(
        "/admin/settings/admin",
        data={"settings_version": "0", "timezone": "Europe/Helsinki", "language": "fi"},
        headers=ORIGIN,
    )
    assert r.status_code == 303 and patches(world) == []
    assert await stored(world) == {"language": "fi"}


async def test_a_refused_zone_saves_nothing_and_keeps_the_form(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    world.tenants.refuse = (403, "missing_right")
    r = await browser.post(
        "/admin/settings/admin",
        data={"settings_version": "0", "timezone": "Europe/Stockholm", "language": "fi"},
        headers=ORIGIN,
    )
    assert r.status_code == 403
    assert "Couldn&#x27;t save" in r.text or "Couldn't save" in r.text
    assert '<option value="Europe/Stockholm" selected>' in r.text
    assert world.tenants.event["time_zone"] == "Europe/Helsinki"
    assert await stored(world) == {}


async def test_a_session_that_ended_before_the_zone_save_goes_to_sign_in(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    world.tenants.refuse = (401, "not_signed_in")
    r = await browser.post(
        "/admin/settings/admin",
        data={"settings_version": "0", "timezone": "Europe/Stockholm", "language": "fi"},
        headers=ORIGIN,
    )
    assert (r.status_code, r.headers.get("location")) == (303, "/admin/sign-in")
    assert await stored(world) == {}


async def test_the_settings_list_shows_the_event_records_zone(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    page = await browser.get("/admin/settings")
    assert "Europe/Helsinki · English" in page.text


async def test_the_settings_answer_carries_the_events_zone(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    world.event["time_zone"] = "Europe/Helsinki"
    with tenant_scope("demo"):
        await world.service.store.put_settings("admin", 0, {"timezone": "UTC", "language": "en"})
    browser = await owner(world, caplog)
    public = await browser.get("/api/admin/settings/admin")
    internal = await world.internal.get(
        "/internal/admin/settings/admin",
        params={"tenant_id": "demo"},
        headers=ServiceIdentity("bot", SERVICE_KEY).headers("admin"),
    )
    for answer in (public, internal):
        assert answer.status_code == 200, answer.text
        assert answer.json()["values"] == {"timezone": "Europe/Helsinki", "language": "en"}


async def test_putting_a_zone_through_the_api_changes_the_event_record(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    r = await browser.put(
        "/api/admin/settings/admin",
        json={"settings_version": 0, "values": {"timezone": "Asia/Tokyo", "language": "en"}},
        headers=ORIGIN,
    )
    assert r.status_code == 200, r.text
    assert patches(world) == [{"time_zone": "Asia/Tokyo", "revision": 3}]
    assert r.json()["values"] == {"timezone": "Asia/Tokyo", "language": "en"}
    assert await stored(world) == {"language": "en"}


async def test_a_zone_the_list_refuses_never_reaches_tenants(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    r = await browser.put(
        "/api/admin/settings/admin",
        json={"settings_version": 0, "values": {"timezone": "Mars/Base", "language": "en"}},
        headers=ORIGIN,
    )
    assert r.status_code == 400 and patches(world) == []


def _profile_zip(zone: str) -> bytes:
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as z:
        profile = {
            "schema_version": 1,
            "name": "Demo Event",
            "modules": ["admin"],
            "settings": {"admin": {"timezone": zone, "language": "en"}},
        }
        z.writestr("profile.yaml", yaml.safe_dump(profile))
    return data.getvalue()


async def test_a_loaded_profiles_zone_becomes_the_events_and_export_carries_it(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    r = await browser.put(
        "/api/admin/profile", content=_profile_zip("America/Toronto"), headers=ORIGIN
    )
    assert r.status_code == 200, r.text
    assert world.tenants.event["time_zone"] == "America/Toronto"
    assert await stored(world) == {"language": "en"}
    exported = await browser.get("/api/admin/profile")
    profile = yaml.safe_load(zipfile.ZipFile(io.BytesIO(exported.content)).read("profile.yaml"))
    assert profile["settings"]["admin"] == {"timezone": "America/Toronto", "language": "en"}


async def test_a_language_only_save_from_a_stale_form_leaves_a_newer_zone(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    # The form was drawn on Helsinki; someone then set Stockholm on the Event page.
    world.tenants.event["time_zone"] = "Europe/Stockholm"
    browser = await owner(world, caplog)
    r = await browser.post(
        "/admin/settings/admin",
        data={
            "settings_version": "0",
            "timezone": "Europe/Helsinki",
            "was.timezone": "Europe/Helsinki",
            "language": "fi",
        },
        headers=ORIGIN,
    )
    assert r.status_code == 303, r.text
    assert patches(world) == []
    assert world.tenants.event["time_zone"] == "Europe/Stockholm"
    assert await stored(world) == {"language": "fi"}


async def test_a_put_that_names_the_zone_it_read_leaves_a_newer_zone(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    world.tenants.event["time_zone"] = "Europe/Stockholm"
    browser = await owner(world, caplog)
    r = await browser.put(
        "/api/admin/settings/admin",
        json={
            "settings_version": 0,
            "values": {"timezone": "Europe/Helsinki", "language": "fi"},
            "was": {"timezone": "Europe/Helsinki"},
        },
        headers=ORIGIN,
    )
    assert r.status_code == 200, r.text
    assert patches(world) == [] and world.tenants.event["time_zone"] == "Europe/Stockholm"


async def test_a_language_only_save_needs_no_answer_from_tenants(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    # Before #891 such a save never needed tenants; the unchanged zone keeps it so (#1343).
    browser = await owner(world, caplog)
    world.tenants.down = {"/api/tenants/current"}
    r = await browser.post(
        "/admin/settings/admin",
        data={
            "settings_version": "0",
            "timezone": "UTC",
            "was.timezone": "UTC",
            "language": "fi",
        },
        headers=ORIGIN,
    )
    assert r.status_code == 303, r.text
    assert await stored(world) == {"language": "fi"}
