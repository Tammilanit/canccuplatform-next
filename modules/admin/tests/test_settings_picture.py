"""A setting that is a picture from Screen's Content (#1707; contracts/admin.md, Settings): the
form shows the chosen picture and a picker of the event's pictures, read through Screen's internal
read for this event only and only for someone who may write the settings; a save takes only a
picture of this event; Upload is there only with Screen's own right to add content."""

from __future__ import annotations

import pytest
from conftest import World, owner_and_member
from fake_pictures import PNG
from lanstage_kit import tenant_scope

from lanstage_admin.declarations import DeclarationError, _build
from lanstage_admin.roles import ROLE_RIGHTS

ORIGIN = {"origin": "https://admin.example.test"}
FORM = "/admin/settings/screen"
KEY = "ready_fallback_asset_id"
LEAD = frozenset({"screen.settings.write"})
LEAD_WITH_CONTENT = frozenset({"screen.settings.write", "screen.content.write"})
CREW = frozenset({"screen.devices.read"})
CONTENT_ONLY = frozenset({"screen.content.write", "screen.content.read"})


@pytest.fixture(autouse=True)
def keep_roles(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(ROLE_RIGHTS, "admin", ROLE_RIGHTS["admin"])


async def holding(world: World, caplog: pytest.LogCaptureFixture, rights: frozenset[str]) -> str:
    """A member's session holding only `rights`, as granted presets would."""
    _, member = await owner_and_member(world, caplog)
    me = (await world.browser(member).get("/api/admin/session")).json()["user"]["id"]
    ROLE_RIGHTS["admin"] = rights
    await world.auth.set_role(me, "admin", "u_owner")
    world.checker.forget_session(member)
    return member


async def owner(world: World, caplog: pytest.LogCaptureFixture) -> str:
    return (await owner_and_member(world, caplog))[0]


async def stored(world: World) -> object:
    with tenant_scope("demo"):
        return (await world.service.store.get_settings("screen"))[1].get(KEY)


async def store(world: World, value: str) -> None:
    with tenant_scope("demo"):
        version, values = await world.service.store.get_settings("screen")
        await world.service.put_settings("screen", version, {**values, KEY: value}, "u_owner")


def picture_reads(world: World) -> list[str]:
    return [
        str(r.url)
        for r in world.parts.seen
        if r.url.path.startswith(("/internal/screen/images", "/internal/screen/assets/"))
    ]


def test_a_declaration_says_a_string_is_a_picture() -> None:
    made = _build("screen", {"key": "fallback", "type": "string", "format": "picture"})
    assert made.format == "picture"
    with pytest.raises(DeclarationError, match="format only applies to string"):
        _build("screen", {"key": "n", "type": "integer", "format": "picture"})


def test_the_stand_in_picture_is_declared_a_picture(world: World) -> None:
    setting = next(s for s in world.service.declarations["screen"] if s.key == KEY)
    assert setting.format == "picture"
    assert setting.label == "Picture to show if it is still not ready"
    assert setting.default == ""


async def test_the_picker_lists_this_events_pictures_and_never_anothers(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    page = (await world.browser(await owner(world, caplog)).get(FORM)).text
    assert "Choose a picture" in page
    assert "poster-final.png" in page and "sunset.png" in page
    assert "other-event-secret.png" not in page
    assert "intro.mp4" not in page  # a video is no picture
    assert all("tenant_id=demo" in url for url in picture_reads(world))
    assert picture_reads(world)


async def test_another_events_picture_is_never_accepted(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    api = world.browser(await owner(world, caplog))
    r = await api.post(FORM, data={"settings_version": "0", KEY: "as_secret"}, headers=ORIGIN)
    assert r.status_code == 400
    assert "Picture to show if it is still not ready must be a picture from Content" in r.text
    r = await api.put(
        "/api/admin/settings/screen", json={"settings_version": 0, "values": {KEY: "as_secret"}}
    )
    assert r.status_code == 400 and r.json()["error"]["code"] == "settings_invalid"
    # Nor a video of this event: the screens show a picture there.
    r = await api.post(FORM, data={"settings_version": "0", KEY: "as_clip"}, headers=ORIGIN)
    assert r.status_code == 400
    assert await stored(world) is None


@pytest.mark.parametrize("value", ["as_poster#x", "x/../as_poster", "as_poster?tenant_id=demo"])
async def test_an_id_that_only_looks_like_a_picture_on_a_path_is_refused(
    world: World, caplog: pytest.LogCaptureFixture, value: str
) -> None:
    api = world.browser(await owner(world, caplog))
    r = await api.post(FORM, data={"settings_version": "0", KEY: value}, headers=ORIGIN)
    assert r.status_code == 400
    assert await stored(world) is None


async def test_a_picture_of_this_event_is_saved_as_its_id(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    api = world.browser(await owner(world, caplog))
    r = await api.post(FORM, data={"settings_version": "0", KEY: "as_poster"}, headers=ORIGIN)
    assert r.status_code == 303, r.text
    assert await stored(world) == "as_poster"
    page = (await api.get(FORM)).text
    assert "poster-final.png" in page and "Change" in page and "Remove" in page
    # Removed: no picture, and the screen keeps the last slide.
    r = await api.post(FORM, data={"settings_version": "1", KEY: ""}, headers=ORIGIN)
    assert r.status_code == 303 and await stored(world) == ""


async def test_with_none_chosen_the_field_offers_to_choose_one(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    page = (await world.browser(await owner(world, caplog)).get(FORM)).text
    assert "Choose a picture" in page
    assert "Without a picture, the screen keeps the last slide." in page
    assert "Asset shown" not in page and "asset&#x27;s id" not in page


async def test_a_gone_picture_says_so_and_still_lets_the_rest_save(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    api = world.browser(await owner(world, caplog))
    await store(world, "as_deleted")
    page = (await api.get(FORM)).text
    assert "This picture is gone" in page and "Choose a picture" in page
    # Saving the form as it stands keeps the stored id: only a changed id is checked.
    data = {"settings_version": "1", KEY: "as_deleted", "heartbeat_seconds": "20"}
    r = await api.post(FORM, data=data, headers=ORIGIN)
    assert r.status_code == 303, r.text
    assert await stored(world) == "as_deleted"


async def test_without_scripts_the_pictures_are_a_plain_list_by_name(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    await store(world, "as_sunset")
    page = (await world.browser(await owner(world, caplog)).get(FORM)).text
    select = page.split(f"name={KEY}", 1)[1].split("</select>", 1)[0]
    assert '<option value="">No picture</option>' in select
    assert '<option value="as_poster">poster-final.png</option>' in select
    assert '<option value="as_sunset" selected>sunset.png</option>' in select


async def test_the_picture_itself_comes_only_from_this_event(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    api = world.browser(await owner(world, caplog))
    r = await api.get(f"{FORM}/pictures/as_poster")
    assert r.status_code == 200 and r.content == PNG
    assert r.headers["content-type"] == "image/png"
    assert (await api.get(f"{FORM}/pictures/as_secret")).status_code == 404
    assert (await api.get(f"{FORM}/pictures/as_poster%23x")).status_code == 404
    assert (await api.get("/admin/settings/notify/pictures/as_poster")).status_code == 404


async def test_upload_is_there_with_screens_right_to_add_content(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    api = world.browser(await holding(world, caplog, LEAD_WITH_CONTENT))
    page = (await api.get(FORM)).text
    assert "data-lanstage-picture-upload" in page and "poster-final.png" in page


async def test_may_write_settings_but_not_content_picks_without_upload(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    api = world.browser(await holding(world, caplog, LEAD))
    page = (await api.get(FORM)).text
    assert "poster-final.png" in page and "Choose a picture" in page
    assert "data-lanstage-picture-upload" not in page
    assert (await api.get(f"{FORM}/pictures/as_poster")).status_code == 200
    r = await api.post(FORM, data={"settings_version": "0", KEY: "as_poster"}, headers=ORIGIN)
    assert r.status_code == 303 and await stored(world) == "as_poster"


@pytest.mark.parametrize("rights", [CREW, CONTENT_ONLY], ids=["neither", "content-only"])
async def test_without_the_settings_right_no_picture_is_read(
    world: World, caplog: pytest.LogCaptureFixture, rights: frozenset[str]
) -> None:
    await store(world, "as_poster")
    api = world.browser(await holding(world, caplog, rights))
    world.parts.seen.clear()
    page = (await api.get(FORM)).text
    assert "Read only" in page and "A picture is chosen." in page
    assert "poster-final.png" not in page and "data-lanstage-picture-upload" not in page
    assert picture_reads(world) == []
    assert (await api.get(f"{FORM}/pictures/as_poster")).status_code == 403
    r = await api.post(FORM, data={"settings_version": "1", KEY: ""}, headers=ORIGIN)
    assert r.status_code == 403 and await stored(world) == "as_poster"
    assert picture_reads(world) == []


async def test_screen_silent_keeps_the_choice_and_says_so(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    await store(world, "as_poster")
    world.parts.down.add("screen")
    api = world.browser(await owner(world, caplog))
    page = (await api.get(FORM)).text
    assert "The pictures can&#x27;t be read just now" in page
    assert 'value="as_poster" selected' in page
    r = await api.post(FORM, data={"settings_version": "1", KEY: "as_sunset"}, headers=ORIGIN)
    assert r.status_code == 503 and await stored(world) == "as_poster"
    body = {"settings_version": 1, "values": {KEY: "as_sunset"}}
    r = await api.put("/api/admin/settings/screen", json=body)
    assert r.status_code == 503 and r.json()["error"]["code"] == "screen_unavailable"


async def test_the_last_changes_name_no_id(world: World, caplog: pytest.LogCaptureFixture) -> None:
    api = world.browser(await owner(world, caplog))
    body = {"settings_version": 0, "values": {KEY: "as_poster"}}
    assert (await api.put("/api/admin/settings/screen", json=body)).status_code == 200
    page = (await api.get("/admin/settings")).text
    assert "chose a picture for" in page and "as_poster" not in page
