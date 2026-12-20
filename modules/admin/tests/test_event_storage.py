"""The Event page's Storage section (#949 Task 8, Q1 B): where the event's files go, its own S3
bucket tested before it saves, its secret never shown again, and the help page for getting a
bucket."""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime

import httpx
import pytest
from conftest import World, owner_and_member
from lanstage_kit.rights import Session

from lanstage_admin.event_views import event_view
from lanstage_admin.event_widgets import EventData

ORIGIN = {"origin": "https://admin.example.test"}
SECRET = "s3cr3t-typed-by-the-person"
BUCKET = {
    "kind": "s3",
    "endpoint": "https://s3.example.test",
    "region": "eu-demo-1",
    "bucket": "demo-files",
    "prefix": "events/demo/",
    "path_style": True,
    "access_key_id": "AKDEMO",
    "secret_set": True,
    "tested_at": "2026-12-05T16:02:00Z",
    "set_by": "event",
    "version": 7,
}
FORM = {
    "storage_kind": "s3",
    "endpoint": "https://s3.example.test",
    "region": "eu-demo-1",
    "bucket": "demo-files",
    "prefix": "events/demo",
    "path_style": "1",
    "access_key_id": "AKDEMO",
    "secret": SECRET,
    "version": "0",
}
REMOTE = {
    "bucket": "demo-files",
    "pending_items": 37,
    "pending_bytes": 1288490189,
    "failing_since": "2026-12-05T12:05:00Z",
    "last_error": "unreachable",
}


def section(page: str, key: str = "storage") -> str:
    found = re.search(rf'<section[^>]*id="{key}".*?</section>', page, re.S)
    assert found, key
    return found.group(0)


async def owner(world: World, caplog: pytest.LogCaptureFixture) -> httpx.AsyncClient:
    session, _ = await owner_and_member(world, caplog)
    return world.browser(session)


async def storage(world: World, caplog: pytest.LogCaptureFixture) -> str:
    r = await (await owner(world, caplog)).get("/admin/event")
    assert r.status_code == 200, r.text
    return section(r.text)


def sent(world: World, path: str) -> dict[str, object]:
    last = [r for r in world.tenants.seen if r.method != "GET" and r.url.path == path][-1]
    body: dict[str, object] = json.loads(last.content)
    return body


async def test_storage_section_not_set(world: World, caplog: pytest.LogCaptureFixture) -> None:
    page = await storage(world, caplog)
    assert re.search(r'name=storage_kind value="platform" checked', page)
    assert not re.search(r'name=storage_kind value="s3" checked', page)
    assert "Platform space: 1.2 GB of 2 GB used." in page
    assert '<progress class="lanstage-meter"' in page
    assert 'name="endpoint" value=""' in page and 'name="bucket" value=""' in page


async def test_storage_sits_after_organisers_and_before_privacy(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    r = await (await owner(world, caplog)).get("/admin/event")
    ids = re.findall(r'<section class="lanstage-card" id="([a-z]+)"', r.text)
    assert ids.index("organisers") + 1 == ids.index("storage") == ids.index("privacy") - 1


async def test_storage_section_set_and_tested(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    world.tenants.target = dict(BUCKET)
    world.tenants.remote = REMOTE | {"pending_items": 0, "pending_bytes": 0, "failing_since": None}
    page = await storage(world, caplog)
    assert re.search(r'name=storage_kind value="s3" checked', page)
    assert 'name="endpoint" value="https://s3.example.test"' in page
    assert 'name="prefix" value="events/demo/"' in page
    assert 'name="version" value="7"' in page
    # 16:02 UTC is 18:02 in Helsinki, on a Saturday.
    assert "Connected · tested Sat 18:02" in page
    assert "Set · last tested Sat 18:02. Leave empty to keep it." in page
    assert "0 files waiting." in page


async def test_secret_field_always_empty(world: World, caplog: pytest.LogCaptureFixture) -> None:
    world.tenants.target = dict(BUCKET)
    browser = await owner(world, caplog)
    page = (await browser.get("/admin/event")).text
    secret = re.search(r"<input[^>]*name=\"secret\"[^>]*>", page)
    assert secret and "type=password" in secret.group(0) and "value" not in secret.group(0)
    world.tenants.refuse = (422, "storage_test_failed")
    refused = await browser.post("/admin/event/storage", data=FORM, headers=ORIGIN)
    tested = await browser.post("/admin/event/storage/test", data=FORM, headers=ORIGIN)
    answer = await browser.post(
        "/admin/event/storage/test", data=FORM, headers=ORIGIN | {"accept": "application/json"}
    )
    for text in (page, refused.text, tested.text, answer.text):
        assert SECRET not in text


async def test_unreachable_shows_backlog(world: World, caplog: pytest.LogCaptureFixture) -> None:
    world.tenants.target = dict(BUCKET)
    world.tenants.remote = dict(REMOTE)
    page = await storage(world, caplog)
    assert "Can&#x27;t reach · since Sat 14:05" in page
    assert "Your bucket hasn&#x27;t answered since Sat 14:05 (unreachable)." in page
    assert "37 files (1.2 GB) wait on the platform" in page
    assert "Nothing is lost." in page


async def test_test_connection_posts_as_person(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    r = await browser.post(
        "/admin/event/storage/test", data=FORM, headers=ORIGIN | {"accept": "application/json"}
    )
    assert r.status_code == 200 and r.json()["ok"] is True
    assert "Wrote, read back and deleted a test file." in r.json()["html"]
    request = [q for q in world.tenants.seen if q.url.path.endswith("/storage/target/test")][-1]
    assert "lanstage_session=" in request.headers["cookie"]
    assert sent(world, "/api/tenants/current/storage/target/test") == {
        "kind": "s3",
        "endpoint": "https://s3.example.test",
        "region": "eu-demo-1",
        "bucket": "demo-files",
        "prefix": "events/demo/",
        "path_style": True,
        "access_key_id": "AKDEMO",
        "secret": SECRET,
    }
    world.tenants.tested = {"ok": False, "step": "resolve", "code": "unreachable"}
    failed = await browser.post(
        "/admin/event/storage/test", data=FORM, headers=ORIGIN | {"accept": "application/json"}
    )
    assert failed.json()["ok"] is False
    assert "Couldn&#x27;t reach s3.example.test (unreachable)." in failed.json()["html"]
    world.tenants.tested = {"ok": False, "step": "put", "code": "denied"}
    page = await browser.post("/admin/event/storage/test", data=FORM, headers=ORIGIN)
    assert "refused the access key while writing a test file (denied)." in section(page.text)
    assert 'name="bucket" value="demo-files"' in section(page.text)


async def test_save_sends_version_and_setting(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    r = await browser.post("/admin/event/storage", data=FORM, headers=ORIGIN)
    assert r.status_code == 303 and r.headers["location"] == "/admin/event?saved=storage#storage"
    body = sent(world, "/api/tenants/current/storage/target")
    assert body["version"] == 0 and body["secret"] == SECRET and body["prefix"] == "events/demo/"
    back = await browser.post(
        "/admin/event/storage", data={"storage_kind": "platform", "version": "1"}, headers=ORIGIN
    )
    assert back.status_code == 303
    assert sent(world, "/api/tenants/current/storage/target") == {"kind": "platform", "version": 1}


async def test_save_without_secret_leaves_it_out(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    world.tenants.target = dict(BUCKET)
    browser = await owner(world, caplog)
    await browser.post(
        "/admin/event/storage", data=FORM | {"secret": "", "version": "7"}, headers=ORIGIN
    )
    assert "secret" not in sent(world, "/api/tenants/current/storage/target")


async def test_save_refused_test_failed_keeps_typed_but_not_secret(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    browser = await owner(world, caplog)
    world.tenants.refuse = (422, "storage_test_failed")
    world.tenants.refused_error = {"test": {"step": "resolve", "code": "unreachable"}}
    r = await browser.post("/admin/event/storage", data=FORM, headers=ORIGIN)
    page = section(r.text)
    assert r.status_code == 422 and "Not saved" in page
    assert "Couldn&#x27;t reach s3.example.test (unreachable)." in page
    assert 'name="bucket" value="demo-files"' in page and SECRET not in r.text
    assert "raw detail" not in r.text


@pytest.mark.parametrize(
    ("refusal", "words"),
    [
        ((409, "version_conflict"), "Someone changed this meanwhile."),
        ((429, "rate_limited"), "at most 10 tests in 10 minutes"),
        ((422, "secret_required"), "Type the secret key again"),
    ],
)
async def test_save_conflict_rate_limited_and_secret_required(
    world: World, caplog: pytest.LogCaptureFixture, refusal: tuple[int, str], words: str
) -> None:
    browser = await owner(world, caplog)
    world.tenants.refuse = refusal
    r = await browser.post("/admin/event/storage", data=FORM, headers=ORIGIN)
    assert r.status_code == refusal[0] and words in section(r.text)
    assert SECRET not in r.text


async def test_rate_limited_says_wait(world: World, caplog: pytest.LogCaptureFixture) -> None:
    browser = await owner(world, caplog)
    world.tenants.refuse = (429, "rate_limited")
    r = await browser.post(
        "/admin/event/storage/test", data=FORM, headers=ORIGIN | {"accept": "application/json"}
    )
    assert r.json()["ok"] is False and "Wait a few minutes" in r.json()["html"]


def test_storage_read_only_without_right() -> None:
    reader = Session("u1", "Aino", frozenset({"admin.settings.read"}), datetime.now(UTC))
    data = EventData(
        tenant={"name": "Demo", "time_zone": "Europe/Helsinki"},
        storage={"quota_bytes": 2147483648, "used_bytes": 1288490189, "remote": REMOTE},
        storage_target_status=403,
    )
    page = section(event_view(reader, data))
    assert "<dt>Where files go</dt><dd>The event&#x27;s own S3 bucket</dd>" in page
    assert "<dt>Bucket</dt><dd>demo-files</dd>" in page
    assert "37 files (1.2 GB) wait on the platform" in page
    assert "Only the event&#x27;s admins can change this." in page
    assert "<form" not in page


def test_storage_read_only_back_on_the_platform_with_files_still_open() -> None:
    """#1258: back on the platform, tenants still answers `remote` (with no bucket) while items
    are open; the read-only view says the platform, with no empty Bucket row."""
    reader = Session("u1", "Aino", frozenset({"admin.settings.read"}), datetime.now(UTC))
    left = {**REMOTE, "bucket": None, "pending_items": 3, "failing_since": None}
    data = EventData(
        tenant={"name": "Demo", "time_zone": "Europe/Helsinki"},
        storage={"quota_bytes": 2147483648, "used_bytes": 1288490189, "remote": left},
        storage_target_status=403,
    )
    page = section(event_view(reader, data))
    assert "<dt>Where files go</dt><dd>The platform</dd>" in page
    assert "<dt>Bucket</dt>" not in page
    assert "3 files waiting." in page


async def test_privacy_no_longer_shows_files_line(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    r = await (await owner(world, caplog)).get("/admin/event")
    assert "used" not in section(r.text, "privacy")
    assert "1.2 GB of 2 GB used" in section(r.text)


async def test_help_link_under_bucket_choice(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    page = await storage(world, caplog)
    s3 = page[page.index('value="s3"') :]
    assert s3.index('<a href="/admin/event/storage/help">How do I get a bucket?</a>') < s3.index(
        'name="endpoint"'
    )


async def test_help_page_serves_the_doc(world: World, caplog: pytest.LogCaptureFixture) -> None:
    r = await (await owner(world, caplog)).get("/admin/event/storage/help")
    assert r.status_code == 200, r.text
    assert "<h1" in r.text and "How do I get a bucket?" in r.text
    assert "<ol>" in r.text and "Test connection" in r.text and "<code>https://</code>" in r.text
    for provider in ("Cloudflare R2", "Backblaze B2", "Hetzner", "UpCloud", "AWS S3"):
        assert provider in r.text
    assert "MinIO or Garage needs <strong>Path-style addresses</strong>" in r.text
    stranger = world.browser()
    refused = await stranger.get("/admin/event/storage/help")
    assert refused.status_code == (await stranger.get("/admin/event")).status_code != 200
