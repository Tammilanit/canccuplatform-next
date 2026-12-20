"""The alert settings change only with `admin.alerts.write` and only audited (O4), whichever way
they come: the alert settings' own `PUT`, admin's whole settings `PUT`, or a profile import."""

from __future__ import annotations

import io
import zipfile

import pytest
import yaml
from conftest import ROOT, World, owner_and_member
from test_alert_api import as_role

from lanstage_admin.roles import ROLE_RIGHTS

SETTINGS = "/api/admin/settings/admin"


@pytest.fixture(autouse=True)
def keep_roles(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(ROLE_RIGHTS, "admin", ROLE_RIGHTS["admin"])


def without_alerts() -> frozenset[str]:
    return ROLE_RIGHTS["admin"] - {"admin.alerts.write"}


def profile_zip(admin: dict[str, object]) -> bytes:
    document = yaml.safe_load((ROOT / "events/demo/profile.yaml").read_text())
    document = {**document, "logos": {}, "sounds": {}}
    document["settings"] = {**document["settings"], "admin": admin}
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("profile.yaml", yaml.safe_dump(document))
    return buffer.getvalue()


async def stored(world: World, owner: str) -> dict[str, object]:
    values: dict[str, object] = (await world.browser(owner).get(SETTINGS)).json()["values"]
    return values


async def test_admin_s_settings_put_changes_no_alert_setting_without_its_right(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, member = await owner_and_member(world, caplog)
    await as_role(world, member, without_alerts())
    browser = world.browser(member)
    off = {"settings_version": 0, "values": {"language": "en", "alerts_screen_dark": False}}
    r = await browser.put(SETTINGS, json=off)
    assert (r.status_code, r.json()["error"]["code"]) == (403, "missing_right")
    assert (await stored(world, owner)).get("alerts_screen_dark", True) is True
    # The rest of admin's settings are still theirs to change.
    other = {"settings_version": 0, "values": {"language": "fi"}}
    assert (await browser.put(SETTINGS, json=other)).status_code == 200
    assert world.audits == []


async def test_admin_s_settings_put_audits_an_alert_setting_it_changes(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    off = {"settings_version": 0, "values": {"alerts_screen_dark": False}}
    assert (await browser.put(SETTINGS, json=off)).status_code == 200
    assert world.audits[-1][2:] == (
        "admin.alert_settings.changed",
        "admin",
        {"alerts_screen_dark": {"old": True, "new": False}},
    )

    async def refused(*_: object) -> None:
        raise ConnectionError("tenants went away")

    assert world.alerts is not None
    world.alerts.audit = refused
    on = {"settings_version": 1, "values": {"alerts_screen_dark": True}}
    assert (await browser.put(SETTINGS, json=on)).status_code == 503
    assert (await stored(world, owner))["alerts_screen_dark"] is False


async def test_a_profile_import_keeps_the_alert_settings_without_their_right(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, member = await owner_and_member(world, caplog)
    put = {"settings_version": 0, "values": {"alerts_screen_dark_minutes": 5}}
    assert (await world.browser(owner).put("/api/admin/alerts/settings", json=put)).is_success
    audited = len(world.audits)
    await as_role(world, member, without_alerts())
    data = profile_zip({"language": "fi", "alerts_screen_dark": False})
    assert (await world.browser(member).put("/api/admin/profile", content=data)).is_success
    values = await stored(world, owner)
    assert values["language"] == "fi"
    assert values["alerts_screen_dark_minutes"] == 5 and "alerts_screen_dark" not in values
    assert len(world.audits) == audited


async def test_a_profile_import_by_the_right_s_holder_is_audited(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    data = profile_zip({"language": "en", "alerts_screen_dark": False})
    assert (await world.browser(owner).put("/api/admin/profile", content=data)).is_success
    assert (await stored(world, owner))["alerts_screen_dark"] is False
    assert world.audits[-1][2:] == (
        "admin.alert_settings.changed",
        "admin",
        {"alerts_screen_dark": {"old": True, "new": False}},
    )
