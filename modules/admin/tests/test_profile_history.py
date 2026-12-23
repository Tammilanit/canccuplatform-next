"""The Event profile page's History (#1520; the admin control room brief, sheet 09 A, U8 A): what
happened to the event's setup, when, by whom and with which profile, newest first."""

from __future__ import annotations

import re
import shutil
from pathlib import Path

import pytest
from conftest import ROOT, World, owner_and_member
from lanstage_kit import tenant_scope
from test_profile_pages import demo_zip

from lanstage_admin import dev_seed
from lanstage_admin.db import ProfileEvent

ORIGIN = {"origin": "https://admin.example.test"}


@pytest.fixture(autouse=True)
def demo(world: World) -> None:
    """The install's demo event, as the image carries it (main.py's LANSTAGE_DEMO_EVENT_DIR)."""
    world.service.demo_dir = ROOT / "events/demo"


@pytest.fixture
def event(world: World) -> Path:
    folder = world.service.files_root / "demo/admin/event"
    shutil.copytree(ROOT / "events/demo", folder)
    return folder


def history_rows(text: str) -> list[list[str]]:
    """The History table's rows, each cell's text without its tags."""
    table = re.search(r'id="lanstage-history".*?<tbody>(.*?)</tbody>', text, re.S)
    assert table is not None, "no History table"
    return [
        [re.sub(r"<[^>]+>", "", cell) for cell in re.findall(r"<td[^>]*>(.*?)</td>", row)]
        for row in re.findall(r"<tr>(.*?)</tr>", table[1])
    ]


async def test_before_anything_the_history_says_so(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    text = (await world.browser(owner).get("/admin/profile")).text
    assert 'id="lanstage-history"' in text
    assert "Nothing saved or loaded yet." in text


async def test_the_history_shows_loads_saves_and_the_demo_newest_first(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    assert (await browser.post("/admin/profile/demo", headers=ORIGIN)).status_code == 303
    assert (await browser.post("/admin/profile/load", headers=ORIGIN)).status_code == 303
    assert (await browser.post("/admin/profile/save", headers=ORIGIN)).status_code == 303
    r = await browser.post(
        "/admin/profile/upload/check",
        files={"profile": ("profile.zip", demo_zip(), "application/zip")},
        headers=ORIGIN,
    )
    token = re.search(r'name="staged" value="([\w-]+)"', r.text)
    assert token is not None
    r = await browser.post("/admin/profile/upload", data={"staged": token[1]}, headers=ORIGIN)
    assert r.status_code == 303
    text = (await browser.get("/admin/profile")).text
    assert "<th>When</th><th>What</th>" in text
    rows = history_rows(text)
    assert [row[1].split("Demo Event")[0] for row in rows] == [
        "Loaded",
        "Saved",
        "Loaded",
        "Started from the demo",
    ]
    for row in rows:
        assert re.fullmatch(r"today \d\d:\d\d", row[0])
        assert row[2:] == ["Olli", "Demo Event"]
    # The Save card says when the event was last saved, and by whom.
    assert re.search(r"Last saved today \d\d:\d\d by Olli", text)


async def test_the_history_shows_the_newest_ten(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    await browser.post("/admin/profile/load", headers=ORIGIN)
    for _ in range(11):
        await browser.post("/admin/profile/save", headers=ORIGIN)
    rows = history_rows((await browser.get("/admin/profile")).text)
    assert len(rows) == 10 and all(row[1].startswith("Saved") for row in rows)


async def test_a_load_whose_history_row_fails_still_loads(
    world: World, event: Path, caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    owner, _ = await owner_and_member(world, caplog)

    async def broken(what: str, name: str, actor: str) -> None:
        raise ConnectionError("postgres went away")

    monkeypatch.setattr(world.service.store, "record_profile", broken)
    r = await world.browser(owner).post("/admin/profile/load", headers=ORIGIN)
    assert r.status_code == 303 and "message=Loaded+Demo+Event" in r.headers["location"]
    assert "could not record the profile's history" in caplog.text


async def test_the_api_s_import_is_a_load_in_the_history(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    r = await browser.put(
        "/api/admin/profile",
        content=demo_zip(),
        headers=ORIGIN | {"content-type": "application/zip"},
    )
    assert r.status_code == 200
    with tenant_scope("demo"):
        (row,) = await world.service.store.profile_history(10)
    assert isinstance(row, ProfileEvent)
    assert (row.what, row.profile_name) == ("loaded", "Demo Event")


async def test_the_dev_seed_s_load_is_a_start_from_the_demo(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    said = await dev_seed.seed_demo_profile(world.service, ROOT / "events/demo", "dev", force=False)
    assert said == dev_seed.LOADED
    rows = history_rows((await world.browser(owner).get("/admin/profile")).text)
    assert [row[1].split("Demo Event")[0] for row in rows] == ["Started from the demo"]
    assert rows[0][2:] == ["Dev seed", "Demo Event"]
