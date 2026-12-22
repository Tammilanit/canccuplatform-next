"""Fixes in admin's pages and API (#1304, sheets 06 and 07): a part's Restart, Logs and switch on
Stack health and the Fixes page for the superadmin only; an incident's Reload, Identify and
Reconnect for who holds their right; each is audited with who ran it and what was live."""

from __future__ import annotations

import pytest
from conftest import World, owner_and_member
from fakes import FakeClients
from lanstage_kit import KitError
from test_alert_api import ON_DUTY, as_role, dark, engine, keep_roles  # noqa: F401
from test_superadmin_sign_in import on_super, superadmin_session

from lanstage_admin.alert_clients import LiveEvent
from lanstage_admin.fix_actions import FixActions
from lanstage_admin.health import Check, Part


def fixes(world: World) -> FixActions:
    assert world.fixes is not None
    return world.fixes


def clients(world: World) -> FakeClients:
    found = fixes(world).clients
    assert isinstance(found, FakeClients)
    return found


def last_audit(world: World) -> tuple[object, ...]:
    return world.audits[-1]


async def checked(world: World) -> None:
    """One health check, so admin knows the stack's parts, and Stack health shows it."""
    check = Check(world.clock[0], (Part("screen", "ok"), Part("bot", "ok")))
    await engine(world).tick(check)
    world.watch.latest = check

    async def current() -> Check:
        return check

    world.watch.current = current  # type: ignore[method-assign]


def live(world: World, *running: str) -> None:
    engine(world).others.live_events["demo"] = LiveEvent("demo", "Demo Event", None)  # type: ignore[attr-defined]
    clients(world).running["demo"] = list(running)


async def test_the_platform_s_fixes_are_the_superadmin_s_only(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    await checked(world)
    for path in ("/api/admin/platform/fixes", "/api/admin/platform/parts/screen/logs"):
        assert (await world.browser(owner).get(path)).status_code == 404, path
    assert (await world.browser(owner).get("/fixes")).status_code == 404
    session = await superadmin_session(world)
    async with on_super(world, session) as browser:
        body = (await browser.get("/api/admin/platform/fixes")).json()
        on = {r["key"]: r["on"] for r in body["rules"]}
        assert on["reload_stuck_screen"] is True and on["reconnect_bot"] is True
        assert (await browser.get("/api/admin/platform/parts/nope/logs")).status_code == 404


async def test_a_restart_while_an_event_is_live_needs_the_part_s_name(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    await checked(world)
    live(world, "a takeover: Opening film")
    session = await superadmin_session(world)
    async with on_super(world, session) as browser:
        guard = (await browser.get("/api/admin/platform/parts/screen/guard")).json()
        assert guard["confirm"] is True
        assert guard["live"][0]["running"] == ["a takeover: Opening film"]
        r = await browser.post("/api/admin/platform/parts/screen/restart", json={})
        assert r.status_code == 409 and r.json()["error"]["code"] == "confirm_required"
        assert r.json()["live"][0]["name"] == "Demo Event"
        r = await browser.post("/api/admin/platform/parts/screen/restart", json={"confirm": "bot"})
        assert r.status_code == 409 and clients(world).calls == []
        r = await browser.post(
            "/api/admin/platform/parts/screen/restart", json={"confirm": "screen"}
        )
        assert r.status_code == 200 and r.json()["result"] == "done"
        assert clients(world).calls == [("restart", "screen")]
        entry = next(a for a in world.audits if "admin.fix.restart" in a)
        assert {"Demo Event": ["a takeover: Opening film"]} in [
            x.get("live") for x in entry if isinstance(x, dict)
        ]
        log = (await browser.get("/api/admin/platform/fixes")).json()["fixes"]
        assert log[0]["action"] == "restart" and log[0]["automatic"] is False
        assert log[0]["tenant_id"] is None


async def test_the_restart_dialog_sits_over_stack_health(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    await checked(world)
    session = await superadmin_session(world)
    async with on_super(world, session) as browser:
        stack = (await browser.get("/stack")).text
        assert "/admin/stack/parts/screen/restart" in stack and "0 restarts today" in stack
        dialog = (await browser.get("/stack/parts/screen/restart")).text
        assert "Restart Screens?" in dialog and 'name="confirm"' not in dialog
        live(world)
        dialog = (await browser.get("/stack/parts/screen/restart")).text
        assert 'name="confirm"' in dialog and "Demo Event" in dialog
        r = await browser.post("/stack/parts/screen/restart", data={"confirm": "scren"})
        assert r.status_code == 200 and 'role="alert"' in r.text and clients(world).calls == []
        r = await browser.post("/stack/parts/screen/restart", data={"confirm": "screen"})
        assert r.status_code == 303 and r.headers["location"] == "/admin/stack?saved=1"
        assert "1 restart today" in (await browser.get("/stack")).text


async def test_a_part_s_lines_are_audited_and_can_be_downloaded(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    await checked(world)
    session = await superadmin_session(world)
    async with on_super(world, session) as browser:
        page = await browser.get("/stack/parts/bot/logs")
        assert page.status_code == 200 and "listening on :8080" in page.text
        assert "admin.fix.logs" in last_audit(world)
        # A read fixes nothing: it is in the audit log, not the fix log (frame 07 A).
        assert (await browser.get("/api/admin/platform/fixes")).json()["fixes"] == []
        r = await browser.get("/stack/parts/bot/logs?download=1")
        assert r.headers["content-type"].startswith("text/plain")
        assert "attachment" in r.headers["content-disposition"]
        assert "listening on :8080" in r.text


async def test_switches_change_from_the_fixes_page_and_the_card(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    await checked(world)
    session = await superadmin_session(world)
    async with on_super(world, session) as browser:
        page = await browser.get("/fixes")
        assert page.status_code == 200 and "Reload a stuck screen" in page.text
        r = await browser.post("/fixes/rules/reconnect_bot", data={"on": "0"})
        assert r.status_code == 303 and r.headers["location"] == "/admin/fixes?saved=1"
        assert "admin.fix_rule.changed" in last_audit(world)
        r = await browser.post("/fixes/rules/restart_down_part", data={"on": "1", "part": "bot"})
        assert r.headers["location"] == "/admin/stack?saved=1"
        rules = (await browser.get("/api/admin/platform/fixes")).json()["rules"]
        on = {r["key"]: r for r in rules}
        assert on["reconnect_bot"]["on"] is False
        assert on["restart_down_part"]["parts"]["bot"] is True
        r = await browser.put(
            "/api/admin/platform/fixes/rules/restart_down_part", json={"on": True, "part": "nope"}
        )
        assert r.status_code == 404


async def test_an_incident_s_reload_needs_the_screens_right_and_notes_its_timeline(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, member = await owner_and_member(world, caplog)
    await engine(world).store.save("demo", [dark()])
    await as_role(world, member, frozenset({"admin.health.read"}))
    page = (await world.browser(member).get("/health-view/incidents/inc1")).text
    assert "/incidents/inc1/reload" not in page
    r = await world.browser(member).post("/health-view/incidents/inc1/reload")
    assert r.status_code == 403 and clients(world).calls == []
    page = (await world.browser(owner).get("/health-view/incidents/inc1")).text
    assert "/incidents/inc1/reload" in page and "/incidents/inc1/identify" in page
    r = await world.browser(owner).post("/health-view/incidents/inc1/reload")
    assert r.status_code == 303 and r.headers["location"].endswith("/incidents/inc1?saved=1")
    [call] = clients(world).calls
    assert call[:4] == ("screen", "demo", "dev1", "reload")
    inc = await engine(world).store.incident("demo", "inc1")
    assert inc is not None and inc.timeline[-1]["what"] == "fix_asked"
    assert "Fix run by Olli" in (await world.browser(owner).get("/health-view/incidents/inc1")).text
    assert (
        await world.browser(owner).post("/health-view/incidents/inc1/reconnect")
    ).status_code == 404


async def test_the_bot_s_reconnect_is_audited_and_a_failure_says_so(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    r = await world.browser(owner).post("/api/admin/fixes/bot/reconnect")
    assert r.status_code == 202 and r.json()["result"] == "done"
    assert "admin.fix.reconnect" in last_audit(world)
    clients(world).refuse["reconnect"] = KitError(
        "this event uses the platform's shared client", status=409, code="shared_client"
    )
    r = await world.browser(owner).post("/api/admin/fixes/bot/reconnect")
    assert r.status_code == 502 and r.json()["error"]["code"] == "fix_failed"
    assert "shared client" in r.json()["error"]["message"]
    r = await world.browser(owner).post("/api/admin/fixes/screens/dev1/reboot")
    assert r.status_code == 400


async def test_screen_s_render_pool_has_no_actions_and_no_switch(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    """Health shows the render pool as a part, but it has no `lanstage.part` label, so the
    sidecar can neither restart it nor read it (contracts/ops.md, Parts)."""
    check = Check(world.clock[0], (Part("screen", "ok"), Part("screen-render", "down")))
    await engine(world).tick(check)
    world.watch.latest = check

    async def current() -> Check:
        return check

    world.watch.current = current  # type: ignore[method-assign]
    session = await superadmin_session(world)
    async with on_super(world, session) as browser:
        stack = (await browser.get("/stack")).text
        assert "/admin/stack/parts/screen/restart" in stack
        assert "/admin/stack/parts/screen-render/" not in stack
        rules = (await browser.get("/api/admin/platform/fixes")).json()["rules"]
        parts = {r["key"]: r.get("parts") for r in rules}["restart_down_part"]
        assert parts == {"screen": False}
        assert (await browser.get("/stack/parts/screen-render/logs")).status_code == 404
        r = await browser.post("/stack/parts/screen-render/restart", data={"confirm": ""})
        assert r.status_code == 404
        # Its incident page offers no action the sidecar would refuse (404 `not_a_part`), and
        # neither does a part's incident whose part health no longer reports; screen's has both.
        down = [
            dark(n, f"part:{part}", "platform")
            for n, part in ((7, "screen-render"), (8, "gone"), (9, "screen"))
        ]
        await engine(world).store.save(None, down)
        for n, part in ((7, "screen-render"), (8, "gone")):
            page = (await browser.get(f"/stack/incidents/inc{n}")).text
            assert f"/admin/stack/parts/{part}/" not in page and ">Logs<" not in page
        page = (await browser.get("/stack/incidents/inc9")).text
        assert "/admin/stack/parts/screen/logs" in page
        assert "/admin/stack/parts/screen/restart" in page
    assert clients(world).calls == []


async def test_part_actions_follow_this_container_s_own_check(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    """Every container checks the stack for itself; the alert engine's facts are only the lease
    holder's. A container that never held the lease still offers each part's actions."""
    check = Check(world.clock[0], (Part("screen", "ok"), Part("bot", "ok")))
    world.watch.latest = check
    assert fixes(world).alerts.parts.facts == {}
    assert fixes(world).parts() == {"screen", "bot"}
    session = await superadmin_session(world)
    async with on_super(world, session) as browser:
        assert (await browser.get("/stack/parts/bot/logs")).status_code == 200


async def test_without_the_sidecar_no_part_offers_restart_logs_or_a_switch(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    await checked(world)
    del clients(world).urls["ops"]  # LANSTAGE_OPS_URL not set
    assert fixes(world).parts() == set()
    session = await superadmin_session(world)
    async with on_super(world, session) as browser:
        stack = (await browser.get("/stack")).text
        assert "/admin/stack/parts/screen/" not in stack
        rules = (await browser.get("/api/admin/platform/fixes")).json()["rules"]
        assert {r["key"]: r.get("parts") for r in rules}["restart_down_part"] == {}


async def test_a_switch_s_audit_names_its_old_value_and_a_no_change_is_not_audited(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    await checked(world)
    await fixes(world).set_switch("u_super", "restart_down_part", "bot", True)
    assert last_audit(world)[-1] == {"on": {"old": False, "new": True}}
    audited = len(world.audits)
    await fixes(world).set_switch("u_super", "restart_down_part", "bot", True)
    assert len(world.audits) == audited
    await fixes(world).set_switch("u_super", "reload_stuck_screen", None, False)
    assert last_audit(world)[-1] == {"on": {"old": True, "new": False}}


async def test_an_unexpected_error_fails_the_fix_and_finishes_its_row(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    clients(world).refuse["reconnect"] = ValueError("Expecting value")
    with pytest.raises(KitError) as failed:
        await fixes(world).reconnect("demo", "u1")
    assert failed.value.code == "fix_failed"
    [done] = fixes(world).engine.store.rows["demo"]  # type: ignore[attr-defined]
    assert (done.result, done.detail) == ("failed", "an unexpected error")
