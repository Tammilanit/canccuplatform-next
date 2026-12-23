"""Loading a profile says first, part by part, what it replaces and what it leaves alone, and
nothing changes before the confirm (#748; the admin control room brief, sheet 09 C, U8)."""

from __future__ import annotations

import io
import os
import re
import shutil
import time
import zipfile
from pathlib import Path

import pytest
from conftest import ROOT, World, owner_and_member
from lanstage_kit import tenant_scope
from test_profile_pages import demo_zip

from lanstage_admin.profile_changes import KEPT
from lanstage_admin.profile_stage import KEEP

ORIGIN = {"origin": "https://admin.example.test"}
FILE = {"profile": ("profile.zip", demo_zip(), "application/zip")}


@pytest.fixture
def event(world: World) -> Path:
    folder = world.service.files_root / "demo/admin/event"
    shutil.copytree(ROOT / "events/demo", folder)
    return folder


def staged_root(world: World) -> Path:
    return world.service.files_root / "demo/admin/staged"


async def unchanged(world: World) -> None:
    """Nothing of the event's setup has been replaced."""
    with tenant_scope("demo"):
        assert await world.service.store.get_profile() is None
        assert (await world.service.store.get_settings("pizza"))[0] == 0
    assert not [r for r in world.tenants.seen if r.method == "PATCH"]


def replaced(text: str) -> dict[str, str]:
    block = text.split("It replaces these parts of the setup:")[1].split("Never touched")[0]
    row = r'<p class="lanstage-list__title">(.*?)</p><p class="lanstage-list__meta">(.*?)</p>'
    return dict(re.findall(row, block))


async def test_load_names_what_it_replaces_part_by_part_and_changes_nothing(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    world.tenants.event["time_zone"] = "UTC"
    world.theming.current["revision"] = 0
    text = (await world.browser(owner).get("/admin/profile/load")).text
    rows = replaced(text)
    assert rows["Time zone"] == "UTC becomes Europe / Helsinki"
    assert rows["Screens settings"] == "Rotation seconds"
    assert rows["Food settings"] == (
        "People can order food: on becomes off; "
        "An order may be settled with whoever paid it: off becomes on"
    )
    assert rows["Look"] == "Colours and fonts, logo" and "Sounds" in rows
    assert f"Never touched:</p><p>{KEPT.replace(chr(39), '&#x27;')}</p>" in text
    assert ">Load and replace</button>" in text
    await unchanged(world)


async def test_a_published_theme_keeps_the_look_the_profile_would_set(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    # The profile's theme and main logo apply only while theming has no published revision
    # (contracts/theming.md), so with one the question does not say the look changes (#1538).
    owner, _ = await owner_and_member(world, caplog)
    world.theming.current["revision"] = 2
    text = (await world.browser(owner).get("/admin/profile/load")).text
    assert "Look" not in replaced(text) and "Sounds" in replaced(text)
    assert "the look published in Theming" in text
    # Theming not answering: the question can't know, so it says what the profile would set.
    world.theming.down = True
    text = (await world.browser(owner).get("/admin/profile/load")).text
    assert replaced(text)["Look"] == "Colours and fonts, logo"


async def test_loading_the_same_profile_again_says_nothing_changes(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    assert (await browser.post("/admin/profile/load", headers=ORIGIN)).status_code == 303
    text = (await browser.get("/admin/profile/load")).text
    assert "Nothing: this setup already matches the profile." in text
    assert "It replaces these parts" not in text


def demo_zip_with(changed: dict[str, bytes]) -> bytes:
    """The demo profile's zip, with other bytes in the files `changed` names."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(demo_zip())) as source, zipfile.ZipFile(buffer, "w") as out:
        for name in source.namelist():
            out.writestr(name, changed.get(name, source.read(name)))
    return buffer.getvalue()


@pytest.mark.parametrize(
    ("asset", "part"),
    [("assets/sounds/chime.wav", "Sounds"), ("assets/logo.svg", "Look")],
)
async def test_a_file_with_other_bytes_at_the_same_path_is_named(
    world: World, event: Path, caplog: pytest.LogCaptureFixture, asset: str, part: str
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    # Nothing published, so the profile's main logo is the one the event shows.
    world.theming.current["revision"] = 0
    browser = world.browser(owner)
    assert (await browser.post("/admin/profile/load", headers=ORIGIN)).status_code == 303
    same = {"profile": ("profile.zip", demo_zip(), "application/zip")}
    r = await browser.post("/admin/profile/upload/check", files=same, headers=ORIGIN)
    assert "Nothing: this setup already matches the profile." in r.text
    other = demo_zip_with({asset: (event / asset).read_bytes() + b"\0"})
    r = await browser.post(
        "/admin/profile/upload/check",
        files={"profile": ("profile.zip", other, "application/zip")},
        headers=ORIGIN,
    )
    assert list(replaced(r.text)) == [part]


async def test_a_load_refuses_a_folder_profile_that_changed_after_the_question(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    text = (await browser.get("/admin/profile/load")).text
    digest = re.search(r'name="digest" value="([0-9a-f]{64})"', text)
    assert digest is not None
    file = event / "profile.yaml"
    file.write_text(file.read_text().replace("rotation_seconds: 15", "rotation_seconds: 30"))
    r = await browser.post("/admin/profile/load", data={"digest": digest[1]}, headers=ORIGIN)
    assert r.status_code == 409 and "changed since you looked" in r.text
    assert re.search(r'name="digest" value="(?!' + digest[1] + ')[0-9a-f]{64}"', r.text)
    await unchanged(world)


async def test_upload_checks_the_file_first_and_changes_nothing(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    form = (await browser.get("/admin/profile/upload")).text
    assert 'action="/admin/profile/upload/check"' in form and ">Check the file</button>" in form
    assert "Load and replace" not in form
    folder_before = (event / "profile.yaml").read_text()
    r = await browser.post("/admin/profile/upload/check", files=FILE, headers=ORIGIN)
    assert r.status_code == 200 and "Upload the Demo Event profile?" in r.text
    assert replaced(r.text)["Food settings"]
    assert (
        '<form method=post action="/admin/profile/upload" id="lanstage-replace" hidden>' in r.text
    )
    await unchanged(world)
    assert (event / "profile.yaml").read_text() == folder_before
    token = re.search(r'name="staged" value="([\w-]+)"', r.text)
    assert token is not None
    r = await browser.post("/admin/profile/upload", data={"staged": token[1]}, headers=ORIGIN)
    assert r.status_code == 303 and "message=Loaded+Demo+Event" in r.headers["location"]
    with tenant_scope("demo"):
        assert (await world.service.store.get_settings("pizza"))[1] == {
            "ordering_open": False,
            "settle_to_payer": True,
        }
    assert not any(staged_root(world).iterdir())


async def test_a_checked_file_loads_once(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    r = await browser.post("/admin/profile/upload/check", files=FILE, headers=ORIGIN)
    token = re.search(r'name="staged" value="([\w-]+)"', r.text)
    assert token is not None
    await browser.post("/admin/profile/upload", data={"staged": token[1]}, headers=ORIGIN)
    r = await browser.post("/admin/profile/upload", data={"staged": token[1]}, headers=ORIGIN)
    assert r.status_code == 409 and "no longer waiting" in r.text
    assert 'action="/admin/profile/upload/check"' in r.text


@pytest.mark.parametrize("token", ["", "../event", "x" * 40, "a/b"])
async def test_a_token_that_names_no_checked_file_loads_nothing(
    world: World, event: Path, caplog: pytest.LogCaptureFixture, token: str
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    r = await world.browser(owner).post(
        "/admin/profile/upload", data={"staged": token}, headers=ORIGIN
    )
    assert r.status_code == 409 and "no longer waiting" in r.text
    await unchanged(world)
    assert (event / "profile.yaml").is_file()


async def test_a_file_checked_long_ago_is_swept_at_the_next_check(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    await browser.post("/admin/profile/upload/check", files=FILE, headers=ORIGIN)
    (old,) = staged_root(world).iterdir()
    os.utime(old, (0, 0))
    await browser.post("/admin/profile/upload/check", files=FILE, headers=ORIGIN)
    assert not old.exists() and len(list(staged_root(world).iterdir())) == 1


async def test_a_file_checked_more_than_an_hour_ago_is_not_loaded(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    # A parallel check may sweep it as it loads, so its confirm refuses it outright (#1538).
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    r = await browser.post("/admin/profile/upload/check", files=FILE, headers=ORIGIN)
    token = re.search(r'name="staged" value="([\w-]+)"', r.text)
    assert token is not None
    os.utime(staged_root(world) / token[1], (0, 0))
    r = await browser.post("/admin/profile/upload", data={"staged": token[1]}, headers=ORIGIN)
    assert r.status_code == 409 and "no longer waiting" in r.text
    await unchanged(world)
    assert not any(staged_root(world).iterdir())


async def test_an_event_keeps_only_its_newest_checked_files(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    # Staged copies sit outside the event's storage quota, so their number is bounded.
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    tokens = []
    for n in range(KEEP + 1):
        r = await browser.post("/admin/profile/upload/check", files=FILE, headers=ORIGIN)
        token = re.search(r'name="staged" value="([\w-]+)"', r.text)
        assert token is not None
        tokens.append(token[1])
        # Distinct ages within the hour, so "newest" does not hang on the clock's resolution.
        os.utime(staged_root(world) / token[1], (time.time() - 600 + n, time.time() - 600 + n))
    assert len(list(staged_root(world).iterdir())) <= KEEP
    assert not (staged_root(world) / tokens[0]).exists()
    r = await browser.post("/admin/profile/upload", data={"staged": tokens[0]}, headers=ORIGIN)
    assert r.status_code == 409
    r = await browser.post("/admin/profile/upload", data={"staged": tokens[-1]}, headers=ORIGIN)
    assert r.status_code == 303


async def test_a_file_that_is_no_profile_is_refused_at_the_check(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    r = await world.browser(owner).post(
        "/admin/profile/upload/check",
        files={"profile": ("notes.zip", b"not a zip", "application/zip")},
        headers=ORIGIN,
    )
    assert r.status_code == 400 and "Couldn&#x27;t load that file" in r.text
    assert "type=file name=profile" in r.text
    assert not staged_root(world).exists() or not any(staged_root(world).iterdir())
    await unchanged(world)


async def test_checking_a_file_needs_the_right_to_write_the_profile(
    world: World, event: Path, caplog: pytest.LogCaptureFixture
) -> None:
    _, member = await owner_and_member(world, caplog)
    r = await world.browser(member).post("/admin/profile/upload/check", files=FILE, headers=ORIGIN)
    assert r.status_code == 303 and r.headers["location"] == "/admin/sign-in"
    assert not staged_root(world).exists()
