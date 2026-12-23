"""Every load and upload from the Event profile page first saves today's setup as a profile, so a
wrong load is undone by loading the copy back (#748; the admin control room brief, sheet 09 C,
U8 A)."""

from __future__ import annotations

import asyncio
import re
import shutil
import zipfile
from pathlib import Path

import httpx
import pytest
import yaml
from conftest import ROOT, World, owner_and_member
from lanstage_kit import tenant_scope
from test_profile_pages import demo_zip

from lanstage_admin.profile_copies import KEEP, Copies

ORIGIN = {"origin": "https://admin.example.test"}
FILE = {"profile": ("profile.zip", demo_zip(), "application/zip")}


@pytest.fixture
def event(world: World) -> Path:
    folder = world.service.files_root / "demo/admin/event"
    shutil.copytree(ROOT / "events/demo", folder)
    return folder


def copies_root(world: World) -> Path:
    return world.service.files_root / "demo/admin/copies"


def copies(world: World) -> list[Path]:
    root = copies_root(world)
    return sorted(root.glob("*.zip"), reverse=True) if root.is_dir() else []


async def rotation(world: World, seconds: int | None = None) -> int:
    """Screen's `rotation_seconds`, set first when `seconds` is given."""
    with tenant_scope("demo"):
        version, values = await world.service.store.get_settings("screen")
        if seconds is not None:
            values = values | {"rotation_seconds": seconds}
            await world.service.put_settings("screen", version, values, "u_test")
        return int((await world.service.store.get_settings("screen"))[1]["rotation_seconds"])


def copied_rotation(file: Path) -> int:
    with zipfile.ZipFile(file) as archive:
        document = yaml.safe_load(archive.read("profile.yaml"))
    return int(document["settings"]["screen"]["rotation_seconds"])


async def load(browser: httpx.AsyncClient) -> httpx.Response:
    return await browser.post("/admin/profile/load", headers=ORIGIN)


async def test_a_load_first_saves_a_copy_of_today_s_setup_and_lists_it(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    await load(browser)
    await rotation(world, 30)
    assert (await load(browser)).status_code == 303
    (file,) = copies(world)
    assert copied_rotation(file) == 30 and await rotation(world) == 15
    text = (await browser.get("/admin/profile")).text
    assert "Saved before a load" in text
    assert re.search(r"today \d\d:\d\d · Olli</p>[^<]*<p[^>]*>Before loading Demo Event<", text)
    download = re.search(r'href="(/admin/profile/copies/[\w-]+/download)"', text)
    assert download is not None
    r = await browser.get(download[1])
    assert r.status_code == 200 and r.content == file.read_bytes()
    assert re.search(r'<form method=post action="/admin/profile/copies/[\w-]+">', text)


async def test_before_the_first_load_there_is_nothing_to_copy_and_no_list(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    question = (await browser.get("/admin/profile/load")).text
    assert "Saved first" not in question
    await load(browser)
    assert copies(world) == []
    assert "Saved before a load" not in (await browser.get("/admin/profile")).text
    question = (await browser.get("/admin/profile/load")).text
    assert "Saved first: a copy of today&#x27;s setup." in question


async def test_an_upload_first_saves_a_copy_too(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    await load(browser)
    await rotation(world, 30)
    r = await browser.post("/admin/profile/upload/check", files=FILE, headers=ORIGIN)
    token = re.search(r'name="staged" value="([\w-]+)"', r.text)
    assert token is not None
    r = await browser.post("/admin/profile/upload", data={"staged": token[1]}, headers=ORIGIN)
    assert r.status_code == 303
    (file,) = copies(world)
    assert copied_rotation(file) == 30 and await rotation(world) == 15


async def test_an_event_keeps_its_newest_copies(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    await load(browser)
    for seconds in range(20, 20 + KEEP + 2):
        await rotation(world, seconds)
        await load(browser)
    kept = copies(world)
    assert len(kept) == KEEP and len(list(copies_root(world).iterdir())) == 2 * KEEP
    assert [copied_rotation(f) for f in kept] == [20 + KEEP + 1, 20 + KEEP, 20 + KEEP - 1]


async def test_a_load_whose_copy_can_t_be_written_does_not_start(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    await load(browser)
    await rotation(world, 30)
    copies_root(world).write_text("in the way")
    r = await load(browser)
    assert r.status_code == 503 and "Couldn&#x27;t save a copy first" in r.text
    assert "Nothing was loaded" in r.text and ">Load and replace</button>" in r.text
    checked = await browser.post("/admin/profile/upload/check", files=FILE, headers=ORIGIN)
    token = re.search(r'name="staged" value="([\w-]+)"', checked.text)
    assert token is not None
    r = await browser.post("/admin/profile/upload", data={"staged": token[1]}, headers=ORIGIN)
    assert r.status_code == 503 and "Couldn&#x27;t save a copy first" in r.text
    # The question again, for the same file, which still waits.
    assert f'name="staged" value="{token[1]}"' in r.text
    assert await rotation(world) == 30


async def test_loading_a_copy_asks_first_and_brings_the_setup_back(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    await load(browser)
    await rotation(world, 30)
    await load(browser)
    page = (await browser.get("/admin/profile")).text
    action = re.search(r'action="(/admin/profile/copies/[\w-]+)"', page)
    assert action is not None
    r = await browser.post(action[1], headers=ORIGIN)
    assert r.status_code == 200 and re.search(r"Load the copy saved today \d\d:\d\d\?", r.text)
    assert ": 15 becomes 30" in r.text and await rotation(world) == 15
    token = re.search(r'name="staged" value="([\w-]+)"', r.text)
    assert token is not None
    r = await browser.post("/admin/profile/upload", data={"staged": token[1]}, headers=ORIGIN)
    assert r.status_code == 303 and await rotation(world) == 30
    # Loading the copy saved one of its own first: that load is undone the same way.
    assert [copied_rotation(f) for f in copies(world)] == [15, 30]


@pytest.mark.parametrize("name", ["nothing-here", "..%2Fevent", "20260101T000000000000-0000000"])
async def test_a_copy_that_is_not_there_is_not_found(
    world: World, event: Path, caplog: pytest.LogCaptureFixture, name: str
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    assert (await browser.get(f"/admin/profile/copies/{name}/download")).status_code == 404
    assert (await browser.post(f"/admin/profile/copies/{name}", headers=ORIGIN)).status_code == 404


async def test_copies_need_the_profile_rights(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, member = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    await load(browser)
    await load(browser)
    (file,) = copies(world)
    r = await world.browser().get(f"/admin/profile/copies/{file.stem}/download")
    assert r.status_code == 303 and r.headers["location"] == "/admin/sign-in"
    r = await world.browser(member).post(f"/admin/profile/copies/{file.stem}", headers=ORIGIN)
    assert r.status_code == 303 and r.headers["location"] == "/admin/sign-in"


async def test_loading_the_copy_back_undoes_a_part_that_had_nothing_stored(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    await load(browser)
    document = yaml.safe_load((event / "profile.yaml").read_text())
    document["settings"]["bot"] = {"stats_window_hours": 5}
    (event / "profile.yaml").write_text(yaml.safe_dump(document))
    assert (await load(browser)).status_code == 303
    with tenant_scope("demo"):
        assert (await world.service.store.get_settings("bot"))[1] == {"stats_window_hours": 5}
    page = (await browser.get("/admin/profile")).text
    action = re.search(r'action="(/admin/profile/copies/[\w-]+)"', page)
    assert action is not None
    r = await browser.post(action[1], headers=ORIGIN)
    assert "Discord bot settings" in r.text
    token = re.search(r'name="staged" value="([\w-]+)"', r.text)
    assert token is not None
    r = await browser.post("/admin/profile/upload", data={"staged": token[1]}, headers=ORIGIN)
    assert r.status_code == 303
    with tenant_scope("demo"):
        assert (await world.service.store.get_settings("bot"))[1] == {}


@pytest.mark.parametrize("way", ["load", "upload"])
async def test_a_load_that_fails_keeps_the_older_copies_and_drops_its_own(
    world: World, event: Path, caplog: pytest.LogCaptureFixture, way: str
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    await load(browser)
    for seconds in range(20, 20 + KEEP):
        await rotation(world, seconds)
        await load(browser)
    before = sorted(p.name for p in copies_root(world).iterdir())
    assert len(before) == 2 * KEEP
    await rotation(world, 50)
    # The profile's time zone is refused at tenants, so the load fails after its copy is saved.
    world.tenants.event["time_zone"] = "UTC"
    world.tenants.refuse = (403, "missing_right")
    if way == "load":
        r = await load(browser)
    else:
        checked = await browser.post("/admin/profile/upload/check", files=FILE, headers=ORIGIN)
        token = re.search(r'name="staged" value="([\w-]+)"', checked.text)
        assert token is not None
        r = await browser.post("/admin/profile/upload", data={"staged": token[1]}, headers=ORIGIN)
    assert r.status_code == 403 and await rotation(world) == 50
    assert sorted(p.name for p in copies_root(world).iterdir()) == before


async def test_a_copy_of_a_setup_with_a_missing_file_can_be_loaded(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    # A folder load only warns about a missing file, so the setup can name one; its copy must
    # still pass the check a copy's load goes through (#1538).
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    await load(browser)
    (event / "assets/sounds/chime.wav").unlink()
    await rotation(world, 30)
    assert (await load(browser)).status_code == 303
    page = (await browser.get("/admin/profile")).text
    action = re.search(r'action="(/admin/profile/copies/[\w-]+)"', page)
    assert action is not None
    r = await browser.post(action[1], headers=ORIGIN)
    assert r.status_code == 200 and ": 15 becomes 30" in r.text
    # The sound is missing today as it was then: loading the copy changes no sounds.
    assert ">Sounds<" not in r.text
    token = re.search(r'name="staged" value="([\w-]+)"', r.text)
    assert token is not None
    r = await browser.post("/admin/profile/upload", data={"staged": token[1]}, headers=ORIGIN)
    assert r.status_code == 303 and await rotation(world) == 30


async def test_a_load_that_ends_first_leaves_a_running_load_s_copies(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    # Two loads of one event overlap: the one that ends first prunes, and must not take the
    # copies of the one still running, which are its only way back (#1538).
    owner, _ = await owner_and_member(world, caplog)
    await load(world.browser(owner))
    store = Copies(world.service)
    with tenant_scope("demo"):
        async with store.around("u_test", "Demo Event", "Europe/Helsinki") as running:
            others = [await store.save("u_test", "Demo Event", "UTC") for _ in range(KEEP)]
            await asyncio.to_thread(store._prune, {c.id for c in others if c})
            listed = {c.id for c in await store.list()}
            assert {c.id for c in running} <= listed
