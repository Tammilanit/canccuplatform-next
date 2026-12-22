"""Health's pages for event crew (Now, History, an incident, Alert settings) and the superadmin's
Stack health: what each shows, who may act there, and that every form's change lands and is
audited as the API's would be."""

from __future__ import annotations

import html
import re
from dataclasses import replace
from datetime import timedelta

import pytest
from conftest import START, World, owner_and_member
from test_alert_api import ON_DUTY, as_role, dark, engine, keep_roles  # noqa: F401
from test_superadmin_sign_in import on_super, superadmin_session

from lanstage_admin.alert_clients import LiveEvent
from lanstage_admin.alert_rules import Fact, Mute
from lanstage_admin.alert_views import event_parts, platform_word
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
    engine(world).others.used["demo"] = (1288490188, 2 * 1024**3)  # type: ignore[attr-defined]
    page = await world.browser(owner).get("/health-view")
    assert page.status_code == 200
    text = page.text
    assert "Needs you" in text and "Screen dev1 in Lobby is dark" in text
    assert "Not sent: outside the window" in text  # never told: the event was not live
    # Sheet 02: the four tiles, the phone's summary line, and each card's Ack, Mute and Open.
    for tile in ("need you", "muted", "fixed by themselves today", "platform"):
        assert f'lanstage-stat__label">{tile}<' in text
    assert "1 need you · 0 muted · platform ok" in text
    assert 'href="/admin/health-view/incidents/inc1/mute"' in text and ">Open</a>" in text
    assert "Last check" in text and "every 10 s" in text
    assert "This event&#x27;s parts" in text or "This event's parts" in text
    assert "Discord bot" in text and "Platform" in text
    assert "Food orders" in text and "Notifications" in text  # on unless switched off
    assert "1.2 of 2 GiB used" in text and "Open devices &rsaquo;</a>" in text
    assert "Nothing is muted." in text and "Fixed by themselves today" in text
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
    assert (
        page.status_code == 200 and "What to check" in page.text and "What still works" in page.text
    )
    assert "since 00:00" in page.text or "since " in page.text
    # "Until the event ends" only for a live event with an end ahead.
    ends = START + timedelta(hours=10)
    engine(world).others.live_events["demo"] = LiveEvent("demo", "Demo", ends)  # type: ignore[attr-defined]
    sheet = await browser.get("/health-view/incidents/inc1/mute")
    assert sheet.status_code == 200 and 'name="for"' in sheet.text
    assert 'value="event_end"' in sheet.text and "never for ever" in sheet.text
    r = await browser.post("/health-view/incidents/inc1/ack", data={"note": "on it"})
    assert r.status_code == 303 and r.headers["location"].endswith("/incidents/inc1?saved=1")
    assert last_audit(world) == "admin.alert.acked"
    r = await browser.post(
        "/health-view/incidents/inc1/mute", data={"for": "1h", "note": "PC moved"}
    )
    assert r.status_code == 303 and last_audit(world) == "admin.alert.muted"
    inc = await engine(world).store.incident("demo", "inc1")
    assert inc is not None and inc.acked_at is not None and inc.muted_until is not None
    page = await browser.get("/health-view")
    assert "Muted" in page.text and "/incidents/inc1/unmute" in page.text
    assert "&quot;PC moved&quot;" in page.text  # the band says who muted it and why
    r = await browser.post("/health-view/incidents/inc1/unmute")
    assert last_audit(world) == "admin.alert.unmuted"
    # The timeline says who acked.
    assert "Acked" in (await browser.get("/health-view/incidents/inc1")).text
    # The alert settings are not on_duty's.
    r = await browser.post("/health-view/alerts", data={"settings_version": "0"})
    assert r.status_code == 403


async def test_an_act_on_an_incident_back_meanwhile_shows_it_back(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    """The page was drawn while it was open; Ack or Mute after it closed changes nothing."""
    owner, _ = await owner_and_member(world, caplog)
    await engine(world).store.save("demo", [replace(dark(), closed_at=START)])
    browser = world.browser(owner)
    for act, data in (("ack", {}), ("mute", {"for": "1h"}), ("unmute", {})):
        r = await browser.post(f"/health-view/incidents/inc1/{act}", data=data)
        assert r.status_code == 303 and r.headers["location"].endswith("/incidents/inc1")
    assert world.audits == []


async def test_history_lists_what_is_back(world: World, caplog: pytest.LogCaptureFixture) -> None:
    owner, _ = await owner_and_member(world, caplog)
    back = dark(2)
    await engine(world).store.save("demo", [replace(back, closed_at=START + timedelta(minutes=5))])
    slow = replace(dark(4, "part:agenda", "platform"), kind="part_slow", state="slow")
    await engine(world).store.save(None, [slow])
    text = (await world.browser(owner).get("/health-view/history")).text
    assert "Screen dev1 in Lobby is dark" in text and "/health-view/incidents/inc2" in text
    # Sheet 03 D: the filters, the day's line, an outcome per row and the retention note; the
    # platform's own incidents in one coarse word, never a part's name (D18).
    assert 'href="/admin/health-view/history?show=screens"' in text
    assert "2 incidents today · longest" in text and ">Auto</span>" in text
    assert (
        "Platform slow" in text and "not yours to fix" in text and "Run of show is slow" not in text
    )
    assert "Kept for the event" in text
    bots = (await world.browser(owner).get("/health-view/history?show=bot")).text
    assert "Screen dev1 in Lobby is dark" not in bots and "No incidents" in bots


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
    first = (await browser.get("/health-view/history?show=all")).text
    assert "/health-view/incidents/inc0" not in first
    older = re.search(r'href="([^"]*history\?show=all&amp;before=[^"]*)"', first)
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
    # plan-alert-settings: the plan's kind names, a row each, Reminders on their own, 40 rem.
    for name in (
        "A screen is dark",
        "A screen is stuck",
        "The bot is offline",
        "Storage nearly full",
    ):
        assert name in page.text
    assert ">Reminders</h2>" in page.text and "lanstage-form-page" in page.text
    assert "Where alerts go" in page.text and "Not set" in page.text  # #1303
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
        assert "no event live · alerts off" in page.text
        dialog = (await browser.get("/stack/alerts")).text
        assert "1 incident is open and was not sent" in dialog and ">7 days<" in dialog
        assert "At most 14 days ahead." in dialog
        day = (START + timedelta(days=3)).date().isoformat()
        r = await browser.post("/stack/alerts", data={"alerts_until": [day, ""]})
        assert r.status_code == 303
        assert (await engine(world).store.alerts_until() or (None,))[0] is not None
        assert last_audit(world) == "admin.platform_alerts.changed"
        dialog = (await browser.get("/stack/alerts")).text
        assert ">Turn off</button>" in dialog
        r = await browser.post("/stack/alerts", data={"alerts_until": day, "off": "1"})
        assert r.status_code == 303 and await engine(world).store.alerts_until() is None
        r = await browser.post("/stack/alerts", data={"alerts_until": day})
        assert (await engine(world).store.alerts_until() or (None,))[0] is not None
        r = await browser.post("/stack/incidents/inc3/ack", data={})
        assert r.status_code == 303
        assert "Acked" in (await browser.get("/stack/incidents/inc3")).text
    async with on_super(world) as anonymous:
        assert (await anonymous.get("/stack")).status_code in (303, 401)


async def test_stack_health_is_in_the_platform_s_shell(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    """plan-stack-health A and C: the console's header, menu and bar, not an event's, on every
    page under /stack."""
    await engine(world).store.save(None, [dark(3, "part:agenda", "platform")])
    session = await superadmin_session(world)
    async with on_super(world, session) as browser:
        for path in ("/stack", "/stack/alerts", "/stack/incidents/inc3"):
            text = (await browser.get(path)).text
            assert '<span class="lanstage-header__pill">Platform</span>' in text, path
            assert "Superadmin console" in text and "lanstage-surface--platform" in text
            assert 'href="/admin/stack" aria-current="page">' in text, path
            assert 'lanstage-header__title">Event<' not in text


async def test_the_summary_and_the_switch_read_one_setting(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    """Look round 2, item 5: an event that is live sends alerts, but the summary's word is the
    switch's, so the two never disagree; the switch's line says that live events send."""
    engine(world).others.live_events["demo"] = LiveEvent("demo", "Demo", None)  # type: ignore[attr-defined]
    session = await superadmin_session(world)
    async with on_super(world, session) as browser:
        text = (await browser.get("/stack")).text
        assert "1 event live · alerts off</span>" in text
        assert "Sent while an event is live: 1 is live now." in text
        day = (START + timedelta(days=3)).date()
        await browser.post("/stack/alerts", data={"alerts_until": day.isoformat()})
        text = (await browser.get("/stack")).text
        assert f"alerts on until {day:%a} {day.day} {day:%b}</span>" in text
        assert 'aria-checked="true"' in text


async def test_the_dialog_s_date_shows_the_day_the_picked_chip_ends(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    """Look round 2, item 4: "7 days" is picked, so the date field shows that day; a chip picked
    without the page's script still wins over the day the field was drawn with."""
    session = await superadmin_session(world)
    week = (START + timedelta(days=7)).date().isoformat()
    three = (START + timedelta(days=3)).date().isoformat()
    async with on_super(world, session) as browser:
        dialog = (await browser.get("/stack/alerts")).text
        assert f'name="alerts_until_day" value="{week}"' in dialog
        assert f'value="{week}" checked>7 days<' in dialog
        assert '<script src="/admin/static/alerts-until.js" defer></script>' in dialog
        await browser.post(
            "/stack/alerts",
            data={"alerts_until": three, "alerts_until_day": week, "alerts_until_shown": week},
        )
        assert (await engine(world).store.alerts_until() or (None,))[0].isoformat() == three  # type: ignore[union-attr]
        # A typed day wins over the chip; the field then shows the day that is set.
        later = (START + timedelta(days=10)).date().isoformat()
        await browser.post(
            "/stack/alerts",
            data={"alerts_until": week, "alerts_until_day": later, "alerts_until_shown": week},
        )
        assert (await engine(world).store.alerts_until() or (None,))[0].isoformat() == later  # type: ignore[union-attr]
        dialog = (await browser.get("/stack/alerts")).text
        assert f'name="alerts_until_day" value="{later}"' in dialog and " checked>" not in dialog


def test_the_platform_word_counts_only_the_parts_the_event_uses() -> None:
    check = Check(START, (Part("admin", "ok"), Part("pizza", "down"), Part("screen", "degraded")))
    assert platform_word(check, {}) == "down"
    assert platform_word(check, {"pizza.enabled": False}) == "slow"
    assert platform_word(check, {"pizza.enabled": False, "screen.enabled": False}) == "ok"


async def test_platform_down_is_one_red_band_and_tile_for_the_crew(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    down = Check(START, (Part("admin", "ok"), Part("notify", "down")))

    async def current() -> Check:
        return down

    world.watch.current = current  # type: ignore[method-assign]
    text = (await world.browser(owner).get("/health-view")).text
    # Sheet 13 E6: a band at the top and a red platform tile, never the part by name.
    assert "Platform: down. The platform team is on it." in text
    assert 'lanstage-stat--down"><p class="lanstage-stat__value">down<' in text
    assert "0 need you · 0 muted · platform down" in text


def test_the_event_s_parts_are_the_modules_it_has_on() -> None:
    facts = {"storage": Fact("storage", False, START, "storage_nearly_full", detail="93")}
    off = {"pizza.enabled": False, "notify.enabled": False}
    rows = event_parts(facts, "ok", off, None, (450 * 1024**2, 512 * 1024**2))
    assert "Food orders" not in rows and "Notifications" not in rows
    assert "450 of 512 MiB used" in rows and "Nearly full" in rows
    # A nearly empty store says MiB, never "0.0 of 2 GiB".
    rows = event_parts({}, "ok", off, None, (12 * 1024**2, 2 * 1024**3))
    assert "12 MiB of 2 GiB used" in rows
    rows = event_parts({}, "ok", {}, Check(START, (Part("pizza", "down"),)), None)
    assert "Orders can&#x27;t be made" in rows or "Orders can't be made" in rows


async def test_the_muted_band_names_who_muted_and_why(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    from dataclasses import replace

    owner, _ = await owner_and_member(world, caplog)
    me = (await world.browser(owner).get("/api/admin/session")).json()["user"]
    until = START + timedelta(hours=1)
    await engine(world).store.save("demo", [replace(dark(), muted_until=until)])
    await engine(world).store.set_mute("demo", "screen:dev1", Mute(until, me["id"], "PC moved"))
    text = (await world.browser(owner).get("/health-view")).text
    assert "0 need you · 1 muted" in text and f"{me['name']}" in text
