"""An upload or a start from the demo replaces the event folder, so when the folder holds a save
that differs from today's setup, that save is kept as a copy too (#1528), beside the copy of
today's setup, and either loads back."""

from __future__ import annotations

import json
import re
import shutil
from pathlib import Path

import httpx
import pytest
from conftest import ROOT, World, owner_and_member
from test_profile_copies import FILE, ORIGIN, copied_rotation, copies, copies_root, load, rotation

from lanstage_admin.profile_copies import KEEP


@pytest.fixture
def event(world: World) -> Path:
    folder = world.service.files_root / "demo/admin/event"
    shutil.copytree(ROOT / "events/demo", folder)
    world.service.demo_dir = ROOT / "events/demo"
    return folder


def of(file: Path) -> str:
    """What a copy is a copy of, from its note: "setup" or "folder"."""
    return str(json.loads(file.with_suffix(".json").read_text()).get("of", "setup"))


async def save(browser: httpx.AsyncClient) -> None:
    assert (await browser.post("/admin/profile/save", headers=ORIGIN)).status_code == 303


async def start_from_demo(browser: httpx.AsyncClient) -> None:
    assert (await browser.post("/admin/profile/demo", headers=ORIGIN)).status_code == 303


async def upload(browser: httpx.AsyncClient) -> None:
    checked = await browser.post("/admin/profile/upload/check", files=FILE, headers=ORIGIN)
    token = re.search(r'name="staged" value="([\w-]+)"', checked.text)
    assert token is not None
    r = await browser.post("/admin/profile/upload", data={"staged": token[1]}, headers=ORIGIN)
    assert r.status_code == 303


async def load_back(browser: httpx.AsyncClient, file: Path) -> None:
    r = await browser.post(f"/admin/profile/copies/{file.stem}", headers=ORIGIN)
    token = re.search(r'name="staged" value="([\w-]+)"', r.text)
    assert token is not None
    r = await browser.post("/admin/profile/upload", data={"staged": token[1]}, headers=ORIGIN)
    assert r.status_code == 303


@pytest.mark.parametrize("way", ["demo", "upload"])
async def test_a_load_that_replaces_the_folder_keeps_its_save_and_today_s_setup(
    world: World, event: Path, caplog: pytest.LogCaptureFixture, way: str
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    await load(browser)
    await rotation(world, 30)
    await save(browser)
    await rotation(world, 40)
    question = (await browser.get("/admin/profile/demo")).text
    assert "Saved first: a copy of today&#x27;s setup, and one of the save" in question
    await (start_from_demo(browser) if way == "demo" else upload(browser))
    assert await rotation(world) == 15
    kept = {of(f): f for f in copies(world)}
    assert sorted(kept) == ["folder", "setup"] and len(copies(world)) == 2
    assert copied_rotation(kept["folder"]) == 30 and copied_rotation(kept["setup"]) == 40
    page = (await browser.get("/admin/profile")).text
    assert "The save in the event folder, before loading Demo Event<" in page
    assert "Before loading Demo Event<" in page
    await load_back(browser, kept["folder"])
    assert await rotation(world) == 30
    await load_back(browser, kept["setup"])
    assert await rotation(world) == 40


@pytest.mark.parametrize("way", ["demo", "upload"])
async def test_no_second_copy_when_the_folder_s_save_is_today_s_setup(
    world: World, event: Path, caplog: pytest.LogCaptureFixture, way: str
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    await load(browser)
    await rotation(world, 30)
    await save(browser)
    question = (await browser.get("/admin/profile/demo")).text
    assert "Saved first: a copy of today&#x27;s setup.<" in question
    await (start_from_demo(browser) if way == "demo" else upload(browser))
    (file,) = copies(world)
    assert of(file) == "setup" and copied_rotation(file) == 30


async def test_no_copy_of_a_folder_the_load_puts_back_as_it_is(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    """The folder holds the demo's files, which the start from the demo writes again: nothing of
    it is lost, so only today's setup is copied."""
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    await load(browser)
    await rotation(world, 30)
    await start_from_demo(browser)
    (file,) = copies(world)
    assert of(file) == "setup" and copied_rotation(file) == 30


async def test_the_copies_keep_their_limit_and_never_drop_this_load_s_two(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    await load(browser)
    # Copies that sort newer than this load's (another container's clock, say): a prune by age
    # alone would keep them and drop this load's.
    root = copies_root(world)
    root.mkdir(parents=True)
    for n in range(KEEP):
        stem = f"29991231T235959000000-0000000{n}"
        (root / f"{stem}.zip").write_bytes(b"zip")
        note = {"at": "2999-12-31T23:59:59+00:00", "by": "u_x", "before": "Other"}
        (root / f"{stem}.json").write_text(json.dumps(note))
    for saved in (30, 31):
        await rotation(world, saved)
        await save(browser)
        await rotation(world, saved + 10)
        await start_from_demo(browser)
        kept = copies(world)
        assert len(kept) == KEEP
        ours = sorted(copied_rotation(f) for f in kept if not f.stem.startswith("2999"))
        assert ours == [saved, saved + 10]
        assert len(list(root.iterdir())) == 2 * KEEP


@pytest.mark.parametrize("way", ["demo", "upload"])
async def test_a_load_that_fails_after_it_replaced_the_folder_keeps_both_copies(
    world: World,
    event: Path,
    caplog: pytest.LogCaptureFixture,
    monkeypatch: pytest.MonkeyPatch,
    way: str,
) -> None:
    """The event after the folder is replaced can't be sent: the setup and the folder are the
    demo's already, so the copies are the only way back to the folder's save and the setup."""
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    await load(browser)
    await rotation(world, 30)
    await save(browser)
    await rotation(world, 40)
    publish = world.service.bus.publish

    async def down(type: str, *args: object, **kwargs: object) -> None:
        if type == "admin.profile.loaded":
            raise ConnectionError("the stream store is down")
        await publish(type, *args, **kwargs)  # type: ignore[arg-type]

    monkeypatch.setattr(world.service.bus, "publish", down)
    with pytest.raises(ConnectionError):
        await (start_from_demo(browser) if way == "demo" else upload(browser))
    assert await rotation(world) == 15
    kept = {of(f): f for f in copies(world)}
    assert sorted(kept) == ["folder", "setup"] and len(copies(world)) == 2
    assert copied_rotation(kept["folder"]) == 30 and copied_rotation(kept["setup"]) == 40


async def test_a_folder_save_that_names_a_missing_file_is_kept_as_a_copy_that_loads(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    """A folder load only warns about a missing file, so the folder's save can name one; its copy
    must still pass the check a copy's load goes through, as the setup's does (#1545)."""
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    await load(browser)
    await rotation(world, 30)
    await save(browser)
    (event / "assets/sounds/chime.wav").unlink()
    await rotation(world, 40)
    await start_from_demo(browser)
    kept = {of(f): f for f in copies(world)}
    assert sorted(kept) == ["folder", "setup"] and copied_rotation(kept["folder"]) == 30
    await load_back(browser, kept["folder"])
    assert await rotation(world) == 30
