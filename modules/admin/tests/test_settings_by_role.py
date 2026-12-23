"""Settings shown by role (#746; contracts/admin.md, Settings): organisers change every module's
settings, a module's lead (`<module>.settings.write`) changes that module's and no other's, the
module's other crew see them read-only, and nobody else sees them. Checked on the server, in the
API and in the pages."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest
from conftest import ROOT, World, owner_and_member
from lanstage_kit import tenant_scope
from lanstage_kit.rights import Session
from lanstage_kit.ui import MENU, menu_for

from lanstage_admin.roles import EVENT_ADMIN_RIGHTS, ROLE_RIGHTS

ORIGIN = {"origin": "https://admin.example.test"}
NOTIFY_LEAD = frozenset({"notify.settings.write", "notify.topics.write", "notify.stats.read"})
NOTIFY_CREW = frozenset({"notify.stats.read"})


@pytest.fixture(autouse=True)
def keep_roles(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(ROLE_RIGHTS, "admin", ROLE_RIGHTS["admin"])


async def holding(
    world: World, caplog: pytest.LogCaptureFixture, rights: frozenset[str]
) -> tuple[str, str]:
    """The owner's session, and a member's holding only `rights` (as granted presets would)."""
    owner, member = await owner_and_member(world, caplog)
    me = (await world.browser(member).get("/api/admin/session")).json()["user"]["id"]
    ROLE_RIGHTS["admin"] = rights
    await world.auth.set_role(me, "admin", "u_owner")
    world.checker.forget_session(member)
    return owner, member


def body(version: int, **values: object) -> dict[str, object]:
    return {"settings_version": version, "values": values}


async def test_a_lead_changes_their_modules_settings_and_no_others(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    _, lead = await holding(world, caplog, NOTIFY_LEAD)
    api = world.browser(lead)
    r = await api.put("/api/admin/settings/notify", json=body(0, hourly_cap=4))
    assert r.status_code == 200 and r.json()["values"]["hourly_cap"] == 4
    for module in ("screen", "agenda", "admin"):
        r = await api.put(f"/api/admin/settings/{module}", json=body(0))
        assert r.status_code == 403 and r.json()["error"]["code"] == "missing_right", module
        assert (await api.get(f"/api/admin/settings/{module}")).status_code == 403, module


async def test_a_modules_crew_read_its_settings_and_cannot_change_them(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    _, crew = await holding(world, caplog, NOTIFY_CREW)
    api = world.browser(crew)
    r = await api.get("/api/admin/settings/notify")
    assert r.status_code == 200 and r.json()["module"] == "notify"
    r = await api.put("/api/admin/settings/notify", json=body(0, hourly_cap=4))
    assert r.status_code == 403 and r.json()["error"]["code"] == "missing_right"
    assert (await api.get("/api/admin/settings/screen")).status_code == 403


async def test_nobody_else_sees_a_modules_settings(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    _, member = await holding(world, caplog, frozenset({"screen.devices.read"}))
    api = world.browser(member)
    assert (await api.get("/api/admin/settings/notify")).status_code == 403
    assert (await api.get("/admin/settings/notify")).status_code == 403
    assert (await world.browser().get("/api/admin/settings/notify")).status_code == 401


async def test_an_organiser_still_changes_every_modules_settings(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    api = world.browser(owner)
    r = await api.put("/api/admin/settings/notify", json=body(0, hourly_cap=5))
    assert r.status_code == 200
    r = await api.put("/api/admin/settings/agenda", json=body(0))
    assert r.status_code == 200


async def test_a_lead_of_a_module_with_no_declared_settings_changes_nothing(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    # Tournament and moments declare no settings in admin: rows written there land where nothing
    # reads them, so they stay the organisers' (#1538).
    lead = frozenset({"tournament.settings.write", "moments.settings.write", "tournament.view"})
    owner, member = await holding(world, caplog, lead)
    api = world.browser(member)
    for module in ("tournament", "moments"):
        r = await api.put(f"/api/admin/settings/{module}", json=body(0, anything=1))
        assert r.status_code == 403 and r.json()["error"]["code"] == "missing_right", module
        assert (await api.get(f"/api/admin/settings/{module}")).status_code == 403, module
        assert (await api.get(f"/admin/settings/{module}")).status_code == 403, module
    r = await world.browser(owner).put("/api/admin/settings/tournament", json=body(0))
    assert r.status_code == 200


async def test_the_list_shows_only_the_settings_the_person_may_see(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, lead = await holding(world, caplog, NOTIFY_LEAD)
    with tenant_scope("demo"):
        await world.service.put_settings("screen", 0, {"offline_after_seconds": 45}, "u1")
        await world.service.put_settings("notify", 0, {"hourly_cap": 3}, "u1")
    text = (await world.browser(lead).get("/admin/settings")).text
    assert 'href="/admin/settings/notify"' in text
    for module in ("screen", "agenda", "games", "bot", "admin"):
        assert f'href="/admin/settings/{module}"' not in text, module
    # The event's access and the other parts' last changes are the organisers'.
    assert "Offline after" not in text and "Event access" not in text
    everything = (await world.browser(owner).get("/admin/settings")).text
    assert 'href="/admin/settings/screen"' in everything and "Event access" in everything


async def test_the_list_needs_some_settings_to_show(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    _, member = await holding(world, caplog, frozenset({"tenants.members.read"}))
    r = await world.browser(member).get("/admin/settings")
    assert r.status_code == 403


async def test_a_lead_sees_the_form_and_saves_it(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    _, lead = await holding(world, caplog, NOTIFY_LEAD)
    browser = world.browser(lead)
    text = (await browser.get("/admin/settings/notify")).text
    assert "data-lanstage-save" in text and "disabled>" not in text
    form = {"settings_version": "0", "hourly_cap": "7", "dm_fallback": "on"}
    r = await browser.post("/admin/settings/notify", data=form, headers=ORIGIN)
    assert r.status_code == 303
    with tenant_scope("demo"):
        assert (await world.service.store.get_settings("notify"))[1]["hourly_cap"] == 7
    r = await browser.post("/admin/settings/screen", data={"settings_version": "0"}, headers=ORIGIN)
    assert r.status_code == 403


async def test_crew_see_the_form_read_only_and_cannot_save_it(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    _, crew = await holding(world, caplog, NOTIFY_CREW)
    browser = world.browser(crew)
    page = await browser.get("/admin/settings/notify")
    assert page.status_code == 200
    assert (
        'lanstage-settings__fields" disabled' in page.text and "data-lanstage-save" not in page.text
    )
    assert "only organisers and the Notifications lead can change them" in page.text
    r = await browser.post(
        "/admin/settings/notify",
        data={"settings_version": "0", "hourly_cap": "7"},
        headers=ORIGIN,
    )
    assert r.status_code == 403
    with tenant_scope("demo"):
        assert (await world.service.store.get_settings("notify"))[0] == 0


def test_the_settings_menu_opens_for_whoever_may_see_some_settings() -> None:
    # The Event menu's Settings: organisers, and anyone holding a right of a part with declared
    # settings (its lead changes them, its other crew see them), so nobody gets an empty list.
    item = next(i for g in MENU["groups"] for i in g["items"] if i["id"] == "settings")
    declared = {p.stem for p in (ROOT / "modules/admin/declarations").glob("*.yaml")} - {"admin"}
    parts = {r for r in EVENT_ADMIN_RIGHTS if r.split(".")[0] in declared}
    assert set(item["rights"]) == {"admin.settings.read"} | parts
    lead = Session("u_lea", "Lea", NOTIFY_LEAD, datetime.now(UTC))
    assert "settings" in {i["id"] for g in menu_for(lead) for i in g["items"]}
