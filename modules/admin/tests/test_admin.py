from __future__ import annotations

import inspect
import io
import json
import shutil
import zipfile
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
import yaml
from conftest import SERVICE_KEY, fake_resolver
from fakes import FakeTenants
from lanstage_kit import Bus, Health, MissingRight, NotSignedIn, ServiceIdentity, tenant_scope
from lanstage_kit.rights import Session
from lanstage_kit.testing import MemoryStreamStore

from lanstage_admin.alert_settings import KEYS as ALERT_KEYS
from lanstage_admin.app import create_app
from lanstage_admin.auth import Auth
from lanstage_admin.auth_memory import MemoryAuthStore
from lanstage_admin.db import MemoryStore, PgStore
from lanstage_admin.declarations import load_declarations
from lanstage_admin.event_owners import TenantsApi
from lanstage_admin.health import HealthWatch
from lanstage_admin.profile import make_validator
from lanstage_admin.service import Service

ROOT = Path(__file__).resolve().parents[3]
RIGHTS = {
    "admin.settings.read",
    "admin.health.read",
    "admin.settings.write",
    "admin.profile.read",
    "admin.profile.write",
}


async def authorize(cookie: str | None, right: str) -> Session:
    if not cookie:
        raise NotSignedIn("sign in first")
    if right not in RIGHTS:
        raise MissingRight(right)
    return Session("u_1", "Tester", frozenset(RIGHTS), datetime.now(UTC) + timedelta(hours=1))


async def viewer(cookie: str | None) -> Session:
    """The session without a right check, as the kit's `session` (the settings' own check)."""
    return await authorize(cookie, "admin.settings.read")


def hello_handler(request: httpx.Request) -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "status": "ok",
            "module": "hello",
            "version": "dev",
            "time": "2026-01-01T00:00:00Z",
            "checks": {},
        },
    )


Parts = tuple[httpx.AsyncClient, Service, MemoryStreamStore, Path]


@pytest.fixture
def tenants() -> FakeTenants:
    """The event record, whose time zone is admin's `timezone` (#891)."""
    return FakeTenants()


@pytest.fixture
def parts(tmp_path: Path, tenants: FakeTenants) -> Parts:
    # The kit's per-tenant files tree: /files/<tenant>/admin/event
    event = tmp_path / "demo/admin/event"
    shutil.copytree(ROOT / "events/demo", event)
    streams = MemoryStreamStore()
    store = MemoryStore()
    service = Service(
        store,
        Bus(streams, "admin"),
        make_validator(ROOT / "contracts/profile.schema.json"),
        tmp_path,
        load_declarations(Path(__file__).parents[1] / "declarations"),
    )
    watch = HealthWatch(
        Health("admin", "dev", {}),
        {"hello": "http://hello/health"},
        httpx.AsyncClient(transport=httpx.MockTransport(hello_handler)),
    )
    auth = Auth(MemoryAuthStore(), service.bus, None, None)
    app = create_app(
        service,
        watch,
        authorize,
        auth,
        fake_resolver({"t": "demo"}),
        identity=ServiceIdentity("admin", SERVICE_KEY),
        viewer=viewer,
        tenants_api=TenantsApi(
            "http://tenants", httpx.AsyncClient(transport=httpx.MockTransport(tenants.handler))
        ),
    )
    client = httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://t",
        cookies={"lanstage_session": "s"},
    )
    return client, service, streams, event


@pytest.fixture
def demo() -> Iterator[None]:
    """Direct service calls run as a request for the demo tenant would."""
    with tenant_scope("demo"):
        yield


async def test_settings_roundtrip_and_conflict(parts: Parts) -> None:
    client, _, streams, _ = parts
    r = await client.get("/api/admin/settings/admin")
    # contracts/admin.md, Groups: how the form groups the declared keys, every key once.
    assert r.json() == {
        "module": "admin",
        "settings_version": 0,
        "values": {"timezone": "Europe/Helsinki"},  # the event record's (#891)
        "groups": [
            {
                "id": "time_and_language",
                "label": "Time and language",
                "description": "How every page of the event shows times and words.",
                "keys": ["timezone", "language"],
            },
            {
                "id": "alerts",
                "label": "Alerts",
                "description": "What alerts the crew, and how soon. Set on Health, Alert settings.",
                "keys": list(ALERT_KEYS),
            },
        ],
    }
    r = await client.put(
        "/api/admin/settings/admin", json={"settings_version": 0, "values": {"language": "fi"}}
    )
    assert r.status_code == 200 and r.json()["settings_version"] == 1
    assert r.json()["groups"][0]["keys"] == ["timezone", "language"]
    r = await client.put(
        "/api/admin/settings/admin", json={"settings_version": 0, "values": {"language": "en"}}
    )
    assert r.status_code == 409 and r.json()["error"]["code"] == "version_conflict"
    r = await client.put(
        "/api/admin/settings/admin", json={"settings_version": 1, "values": {"language": "xx"}}
    )
    assert r.status_code == 400
    assert [c.stream for c in streams.calls] == ["t:demo:events:admin"]
    assert json.loads(streams.calls[0].fields["event"])["tenant"] == "demo"


async def test_settings_event_survives_a_failed_change_log(
    parts: Parts, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, service, streams, _ = parts

    async def broken(*_: object) -> None:
        raise RuntimeError("database gone")

    monkeypatch.setattr(service.store, "record_change", broken)
    r = await client.put(
        "/api/admin/settings/admin", json={"settings_version": 0, "values": {"language": "fi"}}
    )
    assert r.status_code == 200 and r.json()["settings_version"] == 1
    events = [json.loads(c.fields["event"]) for c in streams.calls]
    assert [e["type"] for e in events] == ["admin.settings.changed"]


async def test_rights_required(parts: Parts) -> None:
    client, *_ = parts
    client.cookies.clear()
    r = await client.get("/api/admin/settings/admin")
    assert r.status_code == 401


async def test_settings_form_generated_and_saved(parts: Parts, tenants: FakeTenants) -> None:
    client, service, _, _ = parts
    page = await client.get("/settings/admin")
    assert "name=timezone" in page.text
    assert '<option value="en" selected>English</option>' in page.text
    r = await client.post(
        "/settings/admin",
        data={"settings_version": "0", "timezone": "Europe/Stockholm", "language": "fi"},
    )
    assert r.status_code == 303
    with tenant_scope("demo"):
        stored = await service.get_settings("admin")
    # The zone went to the event record (#891); admin stores the rest.
    assert stored["values"] == {"language": "fi"}
    assert tenants.event["time_zone"] == "Europe/Stockholm"


async def test_health_view_gives_the_crew_one_platform_word(parts: Parts) -> None:
    """Every part by name is Stack health's (test_alert_pages); an event's crew sees the
    platform as one word (D18)."""
    client, *_ = parts
    page = await client.get("/health-view")
    assert "Platform" in page.text and "Every shared part answers" in page.text
    assert "hello" not in page.text


async def test_demo_round_trip(parts: Parts, tmp_path: Path, demo: None) -> None:
    _client, service, streams, event = parts
    original = yaml.safe_load((event / "profile.yaml").read_text())
    result = await service.load_profile("u_1")
    assert result["warnings"] == [] and result["name"] == "Demo Event"
    assert (await service.get_settings("screen"))["values"] == {"rotation_seconds": 15}
    (event / "profile.yaml").unlink()
    await service.save_profile("u_1", "Europe/Helsinki")  # the event record's zone (#891)
    assert yaml.safe_load((event / "profile.yaml").read_text()) == original
    assert (event / "assets/logo.svg").is_file()
    types = [c.fields["event"] for c in streams.calls]
    assert any("admin.profile.loaded" in t for t in types)
    assert any("admin.profile.saved" in t for t in types)


async def test_profile_events_and_results(parts: Parts, demo: None) -> None:
    _client, service, streams, _event = parts
    loaded = await service.load_profile("u_1")
    saved = await service.save_profile("u_1")
    imported = await service.import_zip(await service.export_zip("u_1"), "u_1")
    assert loaded == {"name": "Demo Event", "schema_version": 1, "warnings": []}
    assert saved == imported == {"name": "Demo Event", "schema_version": 1}
    events = [json.loads(c.fields["event"]) for c in streams.calls]
    want = {"profile_name": "Demo Event", "schema_version": 1, "actor_user_id": "u_1"}
    for kind in ("loaded", "saved"):
        datas = [e["data"] for e in events if e["type"] == f"admin.profile.{kind}"]
        assert datas and all(d == want for d in datas)


async def test_load_warns_about_missing_file(parts: Parts, demo: None) -> None:
    _, service, _, event = parts
    (event / "assets/logo.svg").unlink()
    result = await service.load_profile("u_1")
    assert result["warnings"] == ["missing file: assets/logo.svg (named in the profile)"]


async def test_load_rejects_too_new_and_invalid(parts: Parts, demo: None) -> None:
    _client, service, _, event = parts
    doc = yaml.safe_load((event / "profile.yaml").read_text())
    (event / "profile.yaml").write_text(yaml.safe_dump({**doc, "schema_version": 9}))
    with pytest.raises(Exception, match="up to 1") as exc:
        await service.load_profile("u_1")
    assert exc.value.code == "profile_too_new"  # type: ignore[attr-defined]
    (event / "profile.yaml").write_text(yaml.safe_dump({**doc, "bogus": 1}))
    with pytest.raises(Exception) as exc2:
        await service.load_profile("u_1")
    assert exc2.value.code == "profile_invalid"  # type: ignore[attr-defined]


async def test_upgrade_older_version(
    parts: Parts, monkeypatch: pytest.MonkeyPatch, demo: None
) -> None:
    from lanstage_admin import profile

    _, service, _, _event = parts
    monkeypatch.setattr(profile, "CURRENT_VERSION", 2)
    monkeypatch.setitem(profile.UPGRADERS, 1, lambda d: dict(d))
    # schema accepts only 1, so a v2 target needs the validator relaxed
    monkeypatch.setattr(service, "validator", type("V", (), {"iter_errors": lambda s, d: []})())
    result = await service.load_profile("u_1")
    assert result["upgraded_from"] == 1 and result["schema_version"] == 2


async def test_zip_export_import(parts: Parts, demo: None) -> None:
    client, service, _, _event = parts
    await service.load_profile("u_1")
    r = await client.get("/api/admin/profile")
    assert r.status_code == 200
    names = zipfile.ZipFile(io.BytesIO(r.content)).namelist()
    assert "profile.yaml" in names and "assets/logo.svg" in names
    r = await client.put("/api/admin/profile", content=r.content)
    assert r.status_code == 200 and r.json()["name"] == "Demo Event"
    bad = io.BytesIO()
    with zipfile.ZipFile(bad, "w") as z:
        z.writestr("../evil", "x")
    r = await client.put("/api/admin/profile", content=bad.getvalue())
    assert r.status_code == 400 and r.json()["error"]["code"] == "profile_invalid"


async def test_export_leaves_the_event_folder_as_it_is(
    parts: Parts, tenants: FakeTenants, demo: None
) -> None:
    # "Download current profile" before "Load again" must not overwrite what Load would load.
    client, service, _, event = parts
    await service.load_profile("u_1")
    before = (event / "profile.yaml").read_text()
    tenants.event["time_zone"] = "Asia/Tokyo"
    r = await client.get("/api/admin/profile")
    exported = yaml.safe_load(zipfile.ZipFile(io.BytesIO(r.content)).read("profile.yaml"))
    assert exported["settings"]["admin"] == {"timezone": "Asia/Tokyo", "language": "en"}
    assert "assets/logo.svg" in zipfile.ZipFile(io.BytesIO(r.content)).namelist()
    assert (event / "profile.yaml").read_text() == before


async def test_a_load_records_when_and_by_whom(parts: Parts, demo: None) -> None:
    _client, service, _, _event = parts
    assert await service.store.profile_loaded() is None
    await service.load_profile("u_1")
    loaded = await service.store.profile_loaded()
    assert loaded is not None and loaded[1] == "u_1"
    assert datetime.now(UTC) - loaded[0] < timedelta(minutes=1)


async def test_the_event_folder_names_its_profile(parts: Parts, demo: None) -> None:
    _client, service, _, event = parts
    assert await service.folder_profile() == ("Demo Event", None)
    (event / "profile.yaml").write_bytes(b"name: \xff\xfe")
    name, problem = await service.folder_profile()
    assert name is None and problem is not None and "not UTF-8" in problem.message
    (event / "profile.yaml").unlink()
    assert await service.folder_profile() == (None, None)


def test_a_profile_write_always_says_who_loaded_it() -> None:
    # Every write is a load (Service._apply): no caller may leave `loaded_by` out.
    for store in (MemoryStore, PgStore):
        loaded_by = inspect.signature(store.set_profile).parameters["loaded_by"]
        assert loaded_by.default is inspect.Parameter.empty, store
