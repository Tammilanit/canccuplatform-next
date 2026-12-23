"""Start from the demo (#1520; the admin control room brief, sheet 09 A, U8 A): the Event profile
page's third action loads the demo event's profile through the same question as any load."""

from __future__ import annotations

import re
import shutil
from pathlib import Path

import pytest
from conftest import ROOT, World, owner_and_member
from lanstage_kit import tenant_scope

ORIGIN = {"origin": "https://admin.example.test"}


@pytest.fixture(autouse=True)
def demo(world: World) -> None:
    """The install's demo event, as the image carries it (main.py's LANSTAGE_DEMO_EVENT_DIR)."""
    world.service.demo_dir = ROOT / "events/demo"


async def setup_now(world: World) -> tuple[object, int, int]:
    """The profile record and Screen's and Food's settings versions: what a load would change."""
    with tenant_scope("demo"):
        store = world.service.store
        return (
            await store.get_profile(),
            (await store.get_settings("screen"))[0],
            (await store.get_settings("pizza"))[0],
        )


async def test_the_page_offers_three_actions_save_load_and_the_demo(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    text = (await world.browser(owner).get("/admin/profile")).text
    assert '<div class="lanstage-grid lanstage-profile-actions">' in text
    titles = re.findall(r'<h2 class="lanstage-card__title">([^<]+)</h2>', text)
    assert titles[:3] == ["Save this event", "Load a profile", "Start from the demo"]
    assert "A full example event to try things on." in text
    assert 'href="/admin/profile/demo">Use the demo…</a>' in text
    # Nothing loaded yet: nothing to save, and the card says why.
    assert "Nothing to save until a profile is loaded." in text


async def test_use_the_demo_asks_first_and_changes_nothing(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    before = await setup_now(world)
    r = await world.browser(owner).get("/admin/profile/demo")
    assert r.status_code == 200
    assert "Start from the Demo Event?" in r.text
    assert "It replaces these parts of the setup:" in r.text and "Never touched:" in r.text
    assert '<form method=post action="/admin/profile/demo" id="lanstage-replace" hidden>' in r.text
    assert ">Load and replace</button>" in r.text
    # Asking replaces nothing: no profile, no settings, no event folder, no history.
    assert await setup_now(world) == before
    assert not (world.service.files_root / "demo/admin/event").exists()
    with tenant_scope("demo"):
        assert await world.service.store.profile_history(10) == []


async def test_the_confirm_loads_the_demo_profile_and_its_assets(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    text = (await browser.get("/admin/profile/demo")).text
    mark = re.search(r'name="digest" value="(\w+)"', text)
    assert mark is not None
    r = await browser.post("/admin/profile/demo", data={"digest": mark[1]}, headers=ORIGIN)
    assert r.status_code == 303
    assert "message=Started+from+the+Demo+Event" in r.headers["location"]
    with tenant_scope("demo"):
        record = await world.service.store.get_profile()
        assert record is not None and record["name"] == "Demo Event"
        assert (await world.service.store.get_settings("pizza"))[1] == {
            "ordering_open": False,
            "settle_to_payer": True,
        }
    event = world.service.files_root / "demo/admin/event"
    assert (event / "profile.yaml").read_bytes() == (ROOT / "events/demo/profile.yaml").read_bytes()
    assert (event / "assets/logo.svg").is_file()
    # The demo folder itself is only read.
    assert (ROOT / "events/demo/profile.yaml").is_file()


async def test_over_a_loaded_setup_a_copy_is_saved_first(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    assert (await browser.post("/admin/profile/demo", headers=ORIGIN)).status_code == 303
    text = (await browser.get("/admin/profile/demo")).text
    assert "Saved first: a copy of today&#x27;s setup." in text
    assert (await browser.post("/admin/profile/demo", headers=ORIGIN)).status_code == 303
    assert len(list((world.service.files_root / "demo/admin/copies").glob("*.zip"))) == 1
    page = (await browser.get("/admin/profile")).text
    assert "Before loading Demo Event" in page


async def test_a_demo_that_changed_since_the_question_is_asked_again(
    world: World, caplog: pytest.LogCaptureFixture, tmp_path: Path
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    demo = tmp_path / "demo-source"
    shutil.copytree(ROOT / "events/demo", demo)
    world.service.demo_dir = demo
    before = await setup_now(world)
    r = await browser.post("/admin/profile/demo", data={"digest": "0" * 64}, headers=ORIGIN)
    assert r.status_code == 409 and "The demo profile changed since you looked" in r.text
    assert await setup_now(world) == before


async def test_without_the_demo_the_card_says_so_and_nothing_loads(
    world: World, caplog: pytest.LogCaptureFixture, tmp_path: Path
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    world.service.demo_dir = tmp_path / "no-demo"
    text = (await browser.get("/admin/profile")).text
    assert "The demo event isn&#x27;t in this install." in text
    assert 'href="/admin/profile/demo"' not in text
    assert (await browser.get("/admin/profile/demo")).status_code == 404
    before = await setup_now(world)
    assert (await browser.post("/admin/profile/demo", headers=ORIGIN)).status_code == 404
    assert await setup_now(world) == before


async def test_only_who_may_load_a_profile_may_start_from_the_demo(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    _, member = await owner_and_member(world, caplog)
    browser = world.browser(member)
    before = await setup_now(world)
    r = await browser.post("/admin/profile/demo", headers=ORIGIN, follow_redirects=False)
    assert r.status_code in (302, 303, 403)
    assert "Started" not in r.headers.get("location", "")
    assert await setup_now(world) == before
