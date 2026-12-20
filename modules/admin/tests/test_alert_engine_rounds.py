"""The alert engine across rounds: a new engine confirms the parts before it says anything, a
cause or a zone stays one incident until its last member is back, and an event the bus refused
or an audit the tenants module refused is never lost (AGENTS.md, a write that spans two places)."""

from __future__ import annotations

from datetime import timedelta

import pytest
from lanstage_kit import KitError
from test_alert_engine import DEMO, PLATFORM, Desk

from lanstage_admin.alert_kinds import words
from lanstage_admin.health import Check, Part


class Refusing:
    """The next `n` sends of the bus fail, as Valkey gone for a moment would."""

    def __init__(self, desk: Desk) -> None:
        self.left = 0
        inner = desk.streams.xadd

        async def xadd(*args: object, **kwargs: object) -> str:
            if self.left:
                self.left -= 1
                raise ConnectionError("valkey went away")
            return await inner(*args, **kwargs)  # type: ignore[arg-type]

        desk.streams.xadd = xadd  # type: ignore[method-assign]


async def test_a_new_engine_confirms_a_part_down_before_it_opens() -> None:
    desk = Desk()
    desk.live()
    for _ in range(2):
        await desk.check(Part("agenda", "down"))
        assert desk.said(PLATFORM) == []
    await desk.check(Part("agenda", "down"))
    assert desk.said(PLATFORM) == ["admin.alert.opened"]


async def test_a_part_starting_while_admin_starts_says_nothing() -> None:
    """A deploy restarts admin beside a part: its first check sees the part still starting."""
    desk = Desk()
    desk.live()
    await desk.check(Part("tenants", "down"))
    for _ in range(4):
        await desk.check(Part("tenants", "ok"))
    assert desk.said(PLATFORM) == []


async def test_a_zone_stays_one_incident_until_its_last_screen_is_back() -> None:
    desk = Desk()
    desk.live()
    screens = ("aaa111", "bbb222", "ccc333")
    for device in screens:
        await desk.event("screen.device.offline", device_id=device, zone_key="main")
    await desk.tick(2)
    assert desk.said(DEMO) == ["admin.alert.opened"]
    await desk.event("screen.device.online", device_id="aaa111", zone_key="main")
    await desk.tick(1)
    await desk.tick(5)
    assert desk.said(DEMO) == ["admin.alert.opened"]
    [inc] = (await desk.store.open_incidents("demo")).values()
    assert inc.title() == "2 screens in Main hall are dark"
    await desk.event("screen.device.online", device_id="bbb222", zone_key="main")
    await desk.tick(5)
    assert desk.said(DEMO) == ["admin.alert.opened"]
    assert list(await desk.store.open_incidents("demo")) == ["zone:main"]
    await desk.event("screen.device.online", device_id="ccc333", zone_key="main")
    await desk.tick(1)
    assert desk.said(DEMO) == ["admin.alert.opened", "admin.alert.recovered"]


async def test_a_cause_stays_one_incident_until_its_last_part_is_back() -> None:
    desk = Desk()
    desk.live()
    down = {k: Part(k, "down", "v1", "postgres: no answer") for k in ("agenda", "pizza")}
    for _ in range(3):
        await desk.check(*down.values())
    assert desk.said(PLATFORM) == ["admin.alert.opened"]
    for _ in range(6):
        await desk.check(down["agenda"], Part("pizza", "ok", "v1"))
    assert desk.said(PLATFORM) == ["admin.alert.opened"]
    [inc] = (await desk.store.open_incidents(None)).values()
    assert inc.subject == "cause:postgres" and inc.parts == ("Run of show",)
    assert words(inc.kind, inc.name, subject=inc.subject, parts=inc.parts).still_works == (
        "Run of show depends on it and is down with it."
    )
    for _ in range(6):
        await desk.check(Part("agenda", "ok", "v1"), Part("pizza", "ok", "v1"))
    assert desk.said(PLATFORM) == ["admin.alert.opened", "admin.alert.recovered"]


async def test_an_event_the_bus_refused_goes_out_on_the_next_round() -> None:
    desk = Desk()
    desk.live()
    refusing = Refusing(desk)
    await desk.event("screen.device.offline", device_id="dev1", zone_key="lobby")
    refusing.left = 1
    await desk.tick(2.1)
    assert desk.said(DEMO) == []
    [inc] = (await desk.store.open_incidents("demo")).values()
    assert inc.told_at is not None and len(inc.outbox) == 1
    await desk.tick(10 / 60)
    assert desk.said(DEMO) == ["admin.alert.opened"]
    assert (await desk.store.open_incidents("demo"))["screen:dev1"].outbox == ()
    await desk.tick(10 / 60)
    assert desk.said(DEMO) == ["admin.alert.opened"]  # sent once


async def test_a_platform_event_the_bus_refused_goes_out_on_the_next_round() -> None:
    desk = Desk()
    desk.live()
    refusing = Refusing(desk)
    for _ in range(2):
        await desk.check(Part("agenda", "down"))
    refusing.left = 1
    await desk.check(Part("agenda", "down"))
    assert desk.said(PLATFORM) == []
    await desk.check(Part("agenda", "down"))
    assert desk.said(PLATFORM) == ["admin.alert.opened"]


async def test_a_closed_incident_s_refused_event_still_goes_out() -> None:
    desk = Desk()
    desk.live()
    refusing = Refusing(desk)
    await desk.event("screen.device.offline", device_id="dev1", zone_key="lobby")
    await desk.tick(2.1)
    await desk.event("screen.device.online", device_id="dev1", zone_key="lobby")
    refusing.left = 1
    await desk.tick(1)
    assert desk.said(DEMO) == ["admin.alert.opened"]
    assert await desk.store.open_incidents("demo") == {}
    await desk.tick(10 / 60)
    assert desk.said(DEMO) == ["admin.alert.opened", "admin.alert.recovered"]


async def test_an_ack_the_audit_refused_is_not_made() -> None:
    desk = Desk()
    desk.live()
    await desk.event("screen.device.offline", device_id="dev1", zone_key="main")
    await desk.tick(2.1)
    [inc] = (await desk.store.open_incidents("demo")).values()
    audit = desk.engine.audit

    async def refused(*_: object) -> None:
        raise ConnectionError("tenants went away")

    desk.engine.audit = refused
    with pytest.raises(KitError) as refusal:
        await desk.engine.ack("demo", inc.id, "u_1", "on my way")
    assert refusal.value.status == 503
    with pytest.raises(KitError):
        await desk.engine.mute("demo", inc.id, desk.now, "u_1", None)
    kept = (await desk.store.open_incidents("demo"))["screen:dev1"]
    assert kept.acked_at is None and kept.muted_until is None
    assert await desk.store.mutes("demo", desk.now) == {}
    assert desk.said(DEMO) == ["admin.alert.opened"]
    desk.engine.audit = audit
    await desk.engine.ack("demo", inc.id, "u_1", "on my way")
    assert [a[2] for a in desk.audits] == ["admin.alert.acked"]
    assert desk.said(DEMO)[-1] == "admin.alert.acked"


async def test_an_ack_the_bus_refused_goes_out_on_the_next_round() -> None:
    desk = Desk()
    desk.live()
    refusing = Refusing(desk)
    await desk.event("screen.device.offline", device_id="dev1", zone_key="main")
    await desk.tick(2.1)
    [inc] = (await desk.store.open_incidents("demo")).values()
    refusing.left = 1
    acked = await desk.engine.ack("demo", inc.id, "u_1", None)
    assert acked.acked_by == "u_1"
    assert desk.said(DEMO) == ["admin.alert.opened"]
    await desk.tick(10 / 60)
    assert desk.said(DEMO) == ["admin.alert.opened", "admin.alert.acked"]


async def test_a_check_seen_twice_counts_once() -> None:
    """The engine's round and the health loop's run apart: two rounds may see one check, which
    is still one of the 3 in a row."""
    desk = Desk()
    desk.live()
    await desk.check(Part("screen", "ok"))
    for _ in range(2):
        desk.now += timedelta(seconds=10)
        check = Check(desk.now, (Part("screen", "down"),))
        await desk.engine.tick(check)
        desk.now += timedelta(seconds=10)
        await desk.engine.tick(check)
    assert desk.said(PLATFORM) == []
    assert desk.engine.parts.facts["part:screen"].ok
    await desk.check(Part("screen", "down"))
    assert desk.said(PLATFORM) == ["admin.alert.opened"]
