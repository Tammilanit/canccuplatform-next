"""Health's and Stack health's pages after the review follow-ups (#1410): buttons only for the
rights that may press them, the mute choices the event can end, a Turn on that needs a day, and
History's pages past incidents opened in one round."""

from __future__ import annotations

import re
from dataclasses import replace
from datetime import timedelta

import pytest
from conftest import START, World, owner_and_member
from test_alert_api import ON_DUTY, as_role, dark, engine, keep_roles  # noqa: F401
from test_superadmin_sign_in import on_super, superadmin_session

from lanstage_admin.alert_clients import LiveEvent
from lanstage_admin.alert_rules import Mute


async def test_a_reader_of_health_gets_no_ack_mute_or_unmute(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    _, member = await owner_and_member(world, caplog)
    muted_until = START + timedelta(hours=1)
    await engine(world).store.save(
        "demo", [dark(), replace(dark(2, "screen:dev2"), muted_until=muted_until)]
    )
    await engine(world).store.set_mute("demo", "screen:dev2", Mute(muted_until, "u_x", None))
    await as_role(world, member, frozenset({"admin.health.read"}))
    text = (await world.browser(member).get("/health-view")).text
    assert "Screen dev1 in Lobby is dark" in text and ">Open</a>" in text
    for action in ("/ack", "/mute", "/unmute"):
        assert f"/incidents/inc1{action}" not in text and f"/incidents/inc2{action}" not in text
    await as_role(world, member, ON_DUTY)
    text = (await world.browser(member).get("/health-view")).text
    assert "/incidents/inc1/ack" in text and "/incidents/inc1/mute" in text
    assert "/incidents/inc2/unmute" in text


@pytest.mark.parametrize("ends", [None, START - timedelta(hours=1)])
async def test_the_mute_sheet_offers_the_event_s_end_only_when_there_is_one_ahead(
    world: World, caplog: pytest.LogCaptureFixture, ends: object
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    await engine(world).store.save("demo", [dark()])
    engine(world).others.live_events["demo"] = LiveEvent("demo", "Demo", ends)  # type: ignore[attr-defined, arg-type]
    sheet = (await world.browser(owner).get("/health-view/incidents/inc1/mute")).text
    assert 'value="1h"' in sheet and 'value="event_end"' not in sheet


async def test_turn_on_without_a_day_changes_nothing(world: World) -> None:
    session = await superadmin_session(world)
    day = (START + timedelta(days=3)).date().isoformat()
    async with on_super(world, session) as browser:
        await browser.post("/stack/alerts", data={"alerts_until": day})
        r = await browser.post(
            "/stack/alerts",
            data={"alerts_until_day": "", "alerts_until_shown": day},
        )
        assert r.status_code == 400
    held = await engine(world).store.alerts_until()
    assert held is not None and held[0].isoformat() == day


async def test_history_pages_past_incidents_opened_in_one_round(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    same = [replace(dark(n, f"screen:d{n}"), closed_at=START) for n in range(1, 31)]
    await engine(world).store.save("demo", same)
    browser = world.browser(owner)
    seen: list[str] = []
    url = "/health-view/history?show=all"
    for _ in range(3):
        text = (await browser.get(url)).text
        seen += re.findall(r'href="/admin/health-view/incidents/(inc\d+)"', text)
        older = re.search(r'href="(/admin/health-view/history\?show=all&[^"]+)"', text)
        if older is None:
            break
        url = older.group(1).replace("&amp;", "&").removeprefix("/admin")
    assert sorted(set(seen)) == sorted(i.id for i in same)


async def test_the_incidents_api_pages_by_the_last_one_s_time_and_id(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    same = [dark(n, f"screen:d{n}") for n in range(1, 31)]
    await engine(world).store.save("demo", same)
    browser = world.browser(owner)
    first = (await browser.get("/api/admin/incidents")).json()["incidents"]
    last = first[-1]
    params = {"before": last["opened_at"], "before_id": last["id"]}
    rest = (await browser.get("/api/admin/incidents", params=params)).json()["incidents"]
    assert sorted(i["id"] for i in (*first, *rest)) == sorted(i.id for i in same)
