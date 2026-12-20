"""The alerts API (contracts/admin.md, The incidents API): the rights of U1 and the `on_duty`
preset, an event's incidents only on its own hostname, ack and mute audited (O4), the alert
settings, and the platform's incidents and "Alerts on until …" for a superadmin only."""

from __future__ import annotations

import json
from datetime import timedelta

import pytest
from conftest import START, World, owner_and_member
from test_superadmin_sign_in import on_super, superadmin_session

from lanstage_admin.alert_api import platform_alerts
from lanstage_admin.alert_engine import AlertEngine
from lanstage_admin.alert_rules import Incident
from lanstage_admin.presets import PRESETS
from lanstage_admin.roles import ROLE_RIGHTS

ON_DUTY = frozenset(next(p for p in PRESETS if p.id == "on_duty").rights)


def engine(world: World) -> AlertEngine:
    assert world.alerts is not None
    return world.alerts


def dark(n: int = 1, subject: str = "screen:dev1", audience: str = "event") -> Incident:
    return Incident(
        f"inc{n}",
        subject,
        "screen_dark",
        "down",
        "Screen dev1 in Lobby",
        audience,
        START,
        timeline=({"at": START.isoformat(), "what": "opened"},),
    )


async def as_role(world: World, member: str, rights: frozenset[str] | None = None) -> None:
    """Give the member the admin role, holding `rights` when given (as a preset would)."""
    me = (await world.browser(member).get("/api/admin/session")).json()["user"]["id"]
    if rights is not None:
        ROLE_RIGHTS["admin"] = rights
    await world.auth.set_role(me, "admin", "u_owner")
    world.checker.forget_session(member)


@pytest.fixture(autouse=True)
def keep_roles(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(ROLE_RIGHTS, "admin", ROLE_RIGHTS["admin"])


async def test_incidents_need_the_right_to_open_health(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, member = await owner_and_member(world, caplog)
    await engine(world).store.save("demo", [dark()])
    assert (await world.browser().get("/api/admin/incidents")).status_code == 401
    assert (await world.browser(member).get("/api/admin/incidents")).status_code == 403
    r = await world.browser(owner).get("/api/admin/incidents")
    assert r.status_code == 200
    body = r.json()
    assert body["in_window"] is False  # demo is not live here
    [inc] = body["incidents"]
    assert inc["title"] == "Screen dev1 in Lobby is dark" and inc["sent"] is False
    assert inc["to_check"][0] == "Is the screen on, and is its cable in?"
    one = await world.browser(owner).get("/api/admin/incidents/inc1")
    assert one.json()["timeline"][0]["what"] == "opened"


async def test_another_event_s_incident_is_not_there(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    await engine(world).store.save("other", [dark(7)])
    assert (await world.browser(owner).get("/api/admin/incidents/inc7")).status_code == 404
    r = await world.browser(owner).post("/api/admin/incidents/inc7/ack", json={})
    assert r.status_code == 404
    assert (await world.browser(owner).get("/api/admin/incidents")).json()["incidents"] == []


async def test_on_duty_acks_and_mutes_without_the_settings(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    _, member = await owner_and_member(world, caplog)
    await as_role(world, member, ON_DUTY)
    await engine(world).store.save("demo", [dark()])
    crew = world.browser(member)
    assert (await crew.get("/api/admin/settings/admin")).status_code == 403
    r = await crew.post("/api/admin/incidents/inc1/ack", json={"note": "on my way"})
    assert r.status_code == 200 and r.json()["ack_note"] == "on my way"
    me = (await crew.get("/api/admin/session")).json()["user"]["id"]
    assert r.json()["acked_by"] == me
    again = await crew.post("/api/admin/incidents/inc1/ack", json={})
    assert again.json()["acked_by"] == me  # the first ack stands
    r = await crew.post("/api/admin/incidents/inc1/mute", json={"for": "1h", "note": "cable"})
    assert r.json()["muted_until"] == (START + timedelta(hours=1)).isoformat()
    assert (
        await crew.post("/api/admin/incidents/inc1/mute", json={"for": "forever"})
    ).status_code == 400
    assert (await crew.post("/api/admin/incidents/inc1/unmute", json={})).json()[
        "muted_until"
    ] is None
    actions = [a[2] for a in world.audits]
    assert actions == ["admin.alert.acked", "admin.alert.muted", "admin.alert.unmuted"]
    assert world.audits[0][:2] == ("demo", me)
    types = [json.loads(c.fields["event"])["type"] for c in world.streams.calls]
    assert types[-3:] == ["admin.alert.acked", "admin.alert.muted", "admin.alert.muted"]
    r = await crew.put("/api/admin/alerts/settings", json={"settings_version": 0, "values": {}})
    assert r.status_code == 403


async def test_ack_needs_its_own_right(world: World, caplog: pytest.LogCaptureFixture) -> None:
    _, member = await owner_and_member(world, caplog)
    await as_role(world, member, frozenset({"admin.health.read"}))
    await engine(world).store.save("demo", [dark()])
    crew = world.browser(member)
    assert (await crew.get("/api/admin/incidents")).status_code == 200
    assert (await crew.post("/api/admin/incidents/inc1/ack", json={})).status_code == 403
    r = await crew.post("/api/admin/incidents/inc1/mute", json={"for": "15m"})
    assert r.status_code == 403


async def test_the_alert_settings_save_only_their_own_keys(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    r = await browser.get("/api/admin/alerts/settings")
    assert r.json()["values"]["alerts_screen_dark_minutes"] == 2
    put = {"settings_version": 0, "values": {"alerts_screen_dark_minutes": 5}}
    r = await browser.put("/api/admin/alerts/settings", json=put)
    assert r.status_code == 200 and r.json()["values"]["alerts_screen_dark_minutes"] == 5
    assert world.audits[-1][2:] == (
        "admin.alert_settings.changed",
        "admin",
        {"alerts_screen_dark_minutes": {"old": 2, "new": 5}},
    )
    stale = await browser.put("/api/admin/alerts/settings", json=put)
    assert stale.status_code == 409
    other = {"settings_version": 1, "values": {"language": "fi"}}
    assert (await browser.put("/api/admin/alerts/settings", json=other)).status_code == 400
    wrong = {"settings_version": 1, "values": {"alerts_screen_dark_minutes": 99}}
    assert (await browser.put("/api/admin/alerts/settings", json=wrong)).status_code == 400


async def test_the_platform_s_incidents_are_the_superadmin_s(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    await engine(world).store.save(None, [dark(3, "part:agenda", "platform")])
    # Not on an event's hostname, not for an event's session.
    assert (await world.browser(owner).get("/api/admin/platform/incidents")).status_code == 404
    session = await superadmin_session(world)
    async with on_super(world, session) as browser:
        r = await browser.get("/api/admin/platform/incidents")
        assert r.status_code == 200 and [i["id"] for i in r.json()["incidents"]] == ["inc3"]
        r = await browser.post("/api/admin/platform/incidents/inc3/ack", json={})
        assert r.json()["acked_at"] is not None
        # An event's incidents are not on the superadmin hostname.
        assert (await browser.get("/api/admin/incidents")).status_code == 404
    async with on_super(world) as anonymous:
        assert (await anonymous.get("/api/admin/platform/incidents")).status_code == 401


async def test_alerts_on_until_a_day_at_most_14_days_ahead(world: World) -> None:
    session = await superadmin_session(world)
    async with on_super(world, session) as browser:
        r = await browser.get("/api/admin/platform/alerts")
        assert r.json() == {"alerts_until": None, "in_window": False}
        day = (START + timedelta(days=14)).date().isoformat()
        r = await browser.put("/api/admin/platform/alerts", json={"alerts_until": day})
        assert r.json() == {"alerts_until": day, "in_window": True}
        assert world.audits[-1][0] is None  # a platform entry
        assert world.audits[-1][2] == "admin.platform_alerts.changed"
        late = (START + timedelta(days=15)).date().isoformat()
        r = await browser.put("/api/admin/platform/alerts", json={"alerts_until": late})
        assert r.status_code == 400
        r = await browser.put("/api/admin/platform/alerts", json={"alerts_until": None})
        assert r.json()["alerts_until"] is None
    await engine(world).store.set_alerts_until(START.date(), "u_x", START)
    world.clock[0] = START + timedelta(days=1)  # a day that passed reads as off
    assert (await platform_alerts(engine(world)))["alerts_until"] is None


async def test_a_change_the_audit_log_refuses_is_not_made(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    """O4: every ack, mute and settings change is audited, so one that cannot be is refused."""
    owner, _ = await owner_and_member(world, caplog)
    await engine(world).store.save("demo", [dark()])

    async def refused(*_: object) -> None:
        raise ConnectionError("tenants went away")

    audit, engine(world).audit = engine(world).audit, refused
    browser = world.browser(owner)
    r = await browser.post("/api/admin/incidents/inc1/ack", json={})
    assert (r.status_code, r.json()["error"]["code"]) == (503, "tenants_unavailable")
    put = {"settings_version": 0, "values": {"alerts_screen_dark_minutes": 5}}
    assert (await browser.put("/api/admin/alerts/settings", json=put)).status_code == 503
    r = await browser.get("/api/admin/alerts/settings")
    assert r.json()["values"]["alerts_screen_dark_minutes"] == 2
    assert (await engine(world).store.incident("demo", "inc1")).acked_at is None  # type: ignore[union-attr]
    session = await superadmin_session(world)
    async with on_super(world, session) as superadmin:
        day = START.date().isoformat()
        r = await superadmin.put("/api/admin/platform/alerts", json={"alerts_until": day})
        assert r.status_code == 503
    assert await engine(world).store.alerts_until() is None
    engine(world).audit = audit
    stale = {"settings_version": 7, "values": {"alerts_screen_dark_minutes": 5}}
    assert (await browser.put("/api/admin/alerts/settings", json=stale)).status_code == 409
    assert world.audits == []  # a save refused for another reason audits nothing
