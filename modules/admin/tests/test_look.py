"""Each person's own look for organiser pages (#1600): picked under Your account, kept with the
person, carried by every session they hold, at every event and after signing in again."""

from __future__ import annotations

import json

import httpx
import pytest
from conftest import World, owner_and_member
from test_superadmin_sign_in import on_super, superadmin_session

from lanstage_admin.look_db import set_look

OTHER = "https://other.example.test"


def other_event(world: World, session: str) -> httpx.AsyncClient:
    """A browser on another event's hostname, holding the same person's session."""
    return httpx.AsyncClient(
        transport=world.client._transport, base_url=OTHER, cookies={"lanstage_session": session}
    )


async def pick(world: World, session: str, look: str) -> httpx.Response:
    return await world.browser(session).post("/admin/account/look", data={"look": look})


async def test_the_look_page_offers_the_four_looks_and_nobody_has_one_before_choosing(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    page = await world.browser(owner).get("/admin/account/look")
    assert page.status_code == 200
    for label in ("Follow this device", "Dark", "Light", "High contrast"):
        assert f">{label}<" in page.text
    assert 'href="/admin/account"' in page.text  # the crumb back to Your account
    assert "The screens and visitors' pages keep the event's own theme." in page.text
    # Until they choose, nobody's pages change: no look on the root, Dark ticked, as today.
    assert '<html lang="en">' in page.text
    assert 'value="dark" aria-pressed="true"' in page.text
    assert (await world.browser(owner).get("/api/admin/session")).json()["look"] is None


async def test_a_choice_holds_at_another_event_and_after_signing_in_again(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    saved = await pick(world, owner, "light")
    assert saved.status_code == 303
    assert saved.headers["location"] == "/admin/account/look?saved=1"
    page = await world.browser(owner).get("/admin/account/look?saved=1")
    assert '<html lang="en" data-lanstage-look="light">' in page.text
    assert 'value="light" aria-pressed="true"' in page.text
    assert 'value="dark" aria-pressed="false"' in page.text
    # Another event's pages: the same person, the same look.
    async with other_event(world, owner) as there:
        assert (await there.get("/api/admin/session")).json()["look"] == "light"
    # Signed out and in again: the look is the person's, not the session's.
    await world.browser(owner).post("/admin/sign-out")
    world.client.cookies.clear()
    await world.sign_in("1001", "Olli")
    again = world.client.cookies["lanstage_session"]
    assert again != owner
    assert (await world.browser(again).get("/api/admin/session")).json()["look"] == "light"
    home = await world.browser(again).get("/admin/account")
    assert 'data-lanstage-look="light"' in home.text


async def test_follow_this_device_is_kept_as_such_for_the_browser_to_follow(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    await pick(world, owner, "device")
    page = await world.browser(owner).get("/admin/account/look")
    # The device's own scheme picks light or dark (ui.css and the admin tokens' media queries).
    assert '<html lang="en" data-lanstage-look="device">' in page.text
    assert (await world.browser(owner).get("/api/admin/session")).json()["look"] == "device"


async def test_a_change_is_announced_so_every_module_drops_its_cached_session(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, member = await owner_and_member(world, caplog)
    await pick(world, member, "contrast")
    sent = [json.loads(f["event"]) for _, f in world.streams.streams.get("events:admin", [])]
    events = [e for e in sent if e["type"] == "admin.look.changed"]
    assert len(events) == 1
    who = (await world.browser(member).get("/api/admin/session")).json()["user"]["id"]
    assert events[0]["data"] == {"user_id": who, "look": "contrast"}
    # Someone else's look is untouched.
    assert (await world.browser(owner).get("/api/admin/session")).json()["look"] is None


async def test_an_unknown_look_is_refused_and_changes_nothing(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    await pick(world, owner, "light")
    bad = await pick(world, owner, "sepia")
    assert bad.status_code == 400
    assert (await world.browser(owner).get("/api/admin/session")).json()["look"] == "light"


async def test_signed_out_the_pages_send_the_browser_to_sign_in(world: World) -> None:
    r = await world.client.get("/admin/account/look")
    assert r.status_code in (302, 303)
    assert (await world.client.post("/admin/account/look", data={"look": "light"})).status_code in (
        302,
        303,
        401,
    )


async def test_your_account_names_the_person_and_their_look(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    await pick(world, owner, "contrast")
    page = await world.browser(owner).get("/admin/account")
    assert page.status_code == 200
    assert "Olli" in page.text
    assert 'href="/admin/account/look"' in page.text and "High contrast" in page.text
    # Every organiser page's menu leads here from the person's name.
    settings = await world.browser(owner).get("/admin/settings")
    assert 'href="/admin/account"' in settings.text


async def test_the_superadmin_console_wears_the_persons_look(world: World) -> None:
    session = await superadmin_session(world)
    # The same person picked a look at an event: the console wears it too.
    user = (await on_super(world, session).get("/api/admin/session")).json()["user"]["id"]
    await set_look(world.auth.looks, world.auth.bus, user, "light")
    stack = await on_super(world, session).get("/admin/stack")
    assert stack.status_code == 200
    assert '<html lang="en" data-lanstage-look="light">' in stack.text
