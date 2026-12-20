"""Health's pages for event crew (Now, History, an incident, Alert settings) and the superadmin's
Stack health: what each shows, who may act there, and that every form's change lands and is
audited as the API's would be."""

from __future__ import annotations

import html
import re
from datetime import timedelta

import pytest
from conftest import START, World, owner_and_member
from test_alert_api import ON_DUTY, as_role, dark, engine, keep_roles  # noqa: F401
from test_superadmin_sign_in import on_super, superadmin_session

from lanstage_admin.alert_clients import LiveEvent
from lanstage_admin.alert_rules import Fact
from lanstage_admin.alert_views import platform_word
from lanstage_admin.health import Check, Part


def last_audit(world: World) -> str:
    return str(world.audits[-1][2])


async def test_now_shows_what_needs_you_and_the_event_s_parts(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    await engine(world).store.save("demo", [dark()])
    await engine(world).store.put_fact(
        "demo", Fact("bot", False, START, "bot_offline", "Discord bot", detail="token_invalid")
    )
    page = await world.browser(owner).get("/health-view")
    assert page.status_code == 200
    text = page.text
    assert "Needs you" in text and "Screen dev1 in Lobby is dark" in text
    assert "Not sent: outside the window" in text  # never told: the event was not live
    assert "This event&#x27;s parts" in text or "This event's parts" in text
    assert "Discord bot" in text and "Platform" in text
    # Every part by name is Stack health's: the event's crew gets one platform word (D18).
    assert "Turns decks into slides" not in text
    live = await world.browser(owner).get("/health-view/live")
    assert 'data-lanstage-live="needs"' in live.text and "<nav" not in live.text


async def test_nothing_needs_you_when_all_is_back(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    assert "Nothing needs you" in (await world.browser(owner).get("/health-view")).text


async def test_ack_and_mute_from_the_incident_page_are_audited(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    _, member = await owner_and_member(world, caplog)
    await engine(world).store.save("demo", [dark()])
    await as_role(world, member, ON_DUTY)
    browser = world.browser(member)
    page = await browser.get("/health-view/incidents/inc1")
    assert page.status_code == 200 and "What to check" in page.text and 'name="for"' in page.text
    r = await browser.post("/health-view/incidents/inc1/ack", data={"note": "on it"})
    assert r.status_code == 303 and r.headers["location"].endswith("/incidents/inc1?saved=1")
    assert last_audit(world) == "admin.alert.acked"
    r = await browser.post("/health-view/incidents/inc1/mute", data={"for": "1h"})
    assert r.status_code == 303 and last_audit(world) == "admin.alert.muted"
    inc = await engine(world).store.incident("demo", "inc1")
    assert inc is not None and inc.acked_at is not None and inc.muted_until is not None
    page = await browser.get("/health-view")
    assert "Muted" in page.text and "/incidents/inc1/unmute" in page.text
    r = await browser.post("/health-view/incidents/inc1/unmute")
    assert last_audit(world) == "admin.alert.unmuted"
    # The timeline says who acked.
    assert "Acked" in (await browser.get("/health-view/incidents/inc1")).text
    # The alert settings are not on_duty's.
    r = await browser.post("/health-view/alerts", data={"settings_version": "0"})
    assert r.status_code == 403


async def test_history_lists_what_is_back(world: World, caplog: pytest.LogCaptureFixture) -> None:
    owner, _ = await owner_and_member(world, caplog)
    back = dark(2)
    from dataclasses import replace

    await engine(world).store.save("demo", [replace(back, closed_at=START + timedelta(minutes=5))])
    text = (await world.browser(owner).get("/health-view/history")).text
    assert "Screen dev1 in Lobby is dark" in text and "/health-view/incidents/inc2" in text


async def test_history_shows_older_past_the_first_page(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    from dataclasses import replace

    back = [
        replace(
            dark(n, subject=f"screen:dev{n}"),
            opened_at=START + timedelta(minutes=n, microseconds=123000),
            closed_at=START + timedelta(minutes=n + 1),
        )
        for n in range(26)
    ]
    await engine(world).store.save("demo", back)
    browser = world.browser(owner)
    first = (await browser.get("/health-view/history")).text
    assert "/health-view/incidents/inc0" not in first
    older = re.search(r'href="([^"]*history\?before=[^"]*)"', first)
    assert older is not None
    text = (await browser.get(html.unescape(older.group(1)))).text
    assert '/health-view/incidents/inc0"' in text
    assert '/health-view/incidents/inc25"' not in text


async def test_alert_settings_save_with_the_window_line(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    page = await browser.get("/health-view/alerts")
    assert "Alerts are sent while the event is live" in page.text
    assert "alerts_screen_dark_minutes" in page.text
    # Live by its record, but not yet in the engine's live list: no "draft" against "Live".
    assert "Now: the event just went live" in page.text
    current = (await browser.get("/api/admin/alerts/settings")).json()
    form = {
        "settings_version": str(current["settings_version"]),
        "alerts_screen_dark": "on",
        "alerts_screen_dark_minutes": "5",
        "alerts_screen_stuck": "on",
        "alerts_screen_stuck_minutes": "1",
        "alerts_bot_offline": "on",
        "alerts_bot_offline_minutes": "1",
        "alerts_storage_nearly_full": "on",
        "alerts_storage_percent": "90",
        "alerts_reminder_minutes": "30",
    }
    r = await browser.post("/health-view/alerts", data=form)
    assert r.status_code == 303 and r.headers["location"].endswith("/alerts?saved=1")
    saved = (await browser.get("/api/admin/alerts/settings")).json()["values"]
    assert saved["alerts_screen_dark_minutes"] == 5
    assert last_audit(world) == "admin.alert_settings.changed"
    engine(world).others.live_events["demo"] = LiveEvent("demo", "Demo", None)  # type: ignore[attr-defined]
    page = await browser.get("/health-view/alerts")
    assert "Now: the event is live, so alerts are sent." in page.text


async def test_stack_health_is_the_superadmin_s(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    await engine(world).store.save(None, [dark(3, "part:agenda", "platform")])
    assert (await world.browser(owner).get("/stack")).status_code == 404
    session = await superadmin_session(world)
    async with on_super(world, session) as browser:
        page = await browser.get("/stack")
        assert page.status_code == 200
        assert "Not sent: outside the window" in page.text and "Alerts on until" in page.text
        assert "Sign-in, settings, people" in page.text  # every part by name, admin first
        day = (START + timedelta(days=3)).date().isoformat()
        r = await browser.post("/stack/alerts", data={"alerts_until": [day, ""]})
        assert r.status_code == 303
        assert (await engine(world).store.alerts_until() or (None,))[0] is not None
        assert last_audit(world) == "admin.platform_alerts.changed"
        r = await browser.post("/stack/incidents/inc3/ack", data={})
        assert r.status_code == 303
        assert "Acked" in (await browser.get("/stack/incidents/inc3")).text
    async with on_super(world) as anonymous:
        assert (await anonymous.get("/stack")).status_code in (303, 401)


def test_the_platform_word_counts_only_the_parts_the_event_uses() -> None:
    check = Check(START, (Part("admin", "ok"), Part("pizza", "down"), Part("screen", "degraded")))
    assert platform_word(check, {}) == "down"
    assert platform_word(check, {"pizza.enabled": False}) == "slow"
    assert platform_word(check, {"pizza.enabled": False, "screen.enabled": False}) == "ok"
