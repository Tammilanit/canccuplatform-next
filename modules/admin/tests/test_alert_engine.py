"""The alert engine end to end on the memory store and bus: facts from the parts' checks and from
the screens' and the bot's events, the window per audience, the events on the right stream, ack
and mute audited (O4), the storage read and a deleted event."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from fakes import FakeOthers
from lanstage_kit import Bus, Event, KitError
from lanstage_kit.testing import MemoryStreamStore

from lanstage_admin import alert_lease
from lanstage_admin.alert_clients import LiveEvent
from lanstage_admin.alert_engine import AlertEngine, MuteRefused, mute_until
from lanstage_admin.alert_facts import PartWatch, on_event, on_tenants_event
from lanstage_admin.alert_store import MemoryAlertStore
from lanstage_admin.health import Check, Part

T0 = datetime(2026, 12, 20, 20, 0, tzinfo=UTC)


class Desk:
    def __init__(self) -> None:
        self.now = T0
        self.store = MemoryAlertStore()
        self.streams = MemoryStreamStore()
        self.others = FakeOthers()
        self.settings: dict[str, dict[str, Any]] = {}
        self.audits: list[tuple[Any, ...]] = []

        async def settings(tenant: str) -> dict[str, Any]:
            return self.settings.get(tenant, {})

        async def audit(*entry: Any) -> None:
            self.audits.append(entry)

        self.engine = AlertEngine(
            self.store, Bus(self.streams, "admin"), self.others, settings, audit, lambda: self.now
        )

    def live(self, tenant: str = "demo", ends_at: datetime | None = None) -> None:
        self.others.live_events[tenant] = LiveEvent(tenant, "Demo Event", ends_at)

    def events(self, stream: str) -> list[dict[str, Any]]:
        return [json.loads(f["event"]) for _, f in self.streams.streams.get(stream, [])]

    def said(self, stream: str) -> list[str]:
        return [
            e["type"] + ("" if e["data"]["deliver"] else " (kept)") for e in self.events(stream)
        ]

    async def check(self, *parts: Part, minutes: float = 10 / 60) -> None:
        self.now += timedelta(minutes=minutes)
        await self.engine.tick(Check(self.now, parts))

    async def tick(self, minutes: float = 0) -> None:
        self.now += timedelta(minutes=minutes)
        await self.engine.tick(None)

    async def event(self, type_: str, tenant: str = "demo", **data: Any) -> None:
        envelope = Event(
            id=f"e{len(self.audits)}{self.now.timestamp()}",
            type=type_,
            version=1,
            time=self.now.isoformat(),
            source=type_.split(".")[0],
            data=data,
            tenant=tenant,
        )

        async def zones(tenant: str) -> dict[str, str]:
            return {"main": "Main hall", "lobby": "Lobby"}

        await on_event(envelope, self.store, zones)


PLATFORM, DEMO = "events:admin", "t:demo:events:admin"


async def test_a_part_down_three_checks_in_a_row_opens_a_platform_incident() -> None:
    desk = Desk()
    desk.live()
    await desk.check(Part("agenda", "ok"))
    for _ in range(2):
        await desk.check(Part("agenda", "down"))
    assert desk.said(PLATFORM) == []
    await desk.check(Part("agenda", "down"))
    assert desk.said(PLATFORM) == ["admin.alert.opened"]
    opened = desk.events(PLATFORM)[0]
    assert "tenant" not in opened and opened["data"]["audience"] == "platform"
    assert opened["data"]["title"] == "Run of show is down"
    for _ in range(3):
        await desk.check(Part("agenda", "ok"))
    await desk.check(Part("agenda", "ok"), minutes=0.5)
    assert desk.said(PLATFORM) == ["admin.alert.opened", "admin.alert.recovered"]


async def test_a_new_engine_waits_for_its_first_check_before_closing() -> None:
    """A tick before the first check knows nothing of the parts: an open platform incident
    stays open, never "back" then "down" again across a redeploy of admin."""
    desk = Desk()
    desk.live()
    for _ in range(4):
        await desk.check(Part("agenda", "down"))
    desk.engine.parts = PartWatch()  # a new container's engine
    await desk.tick(10 / 60)
    await desk.tick(10 / 60)
    await desk.check(Part("agenda", "down"))
    assert desk.said(PLATFORM) == ["admin.alert.opened"]
    assert list(await desk.store.open_incidents(None)) == ["part:agenda"]


async def test_platform_alerts_wait_for_a_live_event_or_the_switch() -> None:
    """The window: no live event and the switch off keeps it; setting the switch while it is
    still open sends exactly one message."""
    desk = Desk()
    for _ in range(4):
        await desk.check(Part("pizza", "down"))
    assert desk.said(PLATFORM) == ["admin.alert.opened (kept)"]
    await desk.check(Part("pizza", "down"), minutes=60)
    assert desk.said(PLATFORM) == ["admin.alert.opened (kept)"]
    await desk.store.set_alerts_until(desk.now.date(), "u_super", desk.now)
    await desk.check(Part("pizza", "down"))
    await desk.check(Part("pizza", "down"))
    assert desk.said(PLATFORM)[1:] == ["admin.alert.reminded"]
    # The switch runs out at the end of its day: the next reminder is kept, not sent.
    await desk.store.set_alerts_until(date(2026, 12, 20), "u_super", desk.now)
    await desk.check(Part("pizza", "down"), minutes=240)
    assert desk.said(PLATFORM)[2:] == []


async def test_the_last_live_event_ending_closes_the_platform_window() -> None:
    desk = Desk()
    desk.live()
    for _ in range(4):
        await desk.check(Part("pizza", "down"))
    desk.others.live_events.clear()
    await desk.check(Part("pizza", "down"), minutes=31)
    assert desk.said(PLATFORM) == ["admin.alert.opened"]


async def test_one_cause_for_many_parts_and_deploy_grace() -> None:
    desk = Desk()
    desk.live()
    down = [Part(k, "down", "v1", "postgres: no answer") for k in ("agenda", "pizza")]
    for _ in range(3):
        await desk.check(*down)
    events = desk.events(PLATFORM)
    assert [e["data"]["subject"] for e in events] == ["cause:postgres"]
    assert events[0]["data"]["title"] == "Postgres is not answering"
    new = Desk()
    new.live()
    await new.check(Part("screen", "ok", "v1"))
    for _ in range(3):
        await new.check(Part("screen", "down", "v2"))
    assert new.said(PLATFORM) == ["admin.alert.opened (kept)"]  # a new version: 3 min grace


async def test_a_part_told_down_that_returns_with_a_new_version_is_back() -> None:
    """#1591: the new version starts deploy grace, which must not swallow the "is back"."""
    desk = Desk()
    desk.live()
    for _ in range(3):
        await desk.check(Part("screen", "down", "v1"))
    assert desk.said(PLATFORM) == ["admin.alert.opened"]
    for _ in range(3):
        await desk.check(Part("screen", "ok", "v2"))
    await desk.check(Part("screen", "ok", "v2"), minutes=0.5)
    assert desk.said(PLATFORM) == ["admin.alert.opened", "admin.alert.recovered"]


async def test_a_dark_screen_of_a_live_event_and_its_recovery() -> None:
    desk = Desk()
    desk.live()
    await desk.event("screen.device.offline", device_id="dev123456", zone_key="lobby")
    await desk.tick(1.9)
    assert desk.said(DEMO) == []
    await desk.tick(0.2)
    assert desk.said(DEMO) == ["admin.alert.opened"]
    assert desk.events(DEMO)[0]["data"]["title"] == "Screen dev123 in Lobby is dark"
    assert desk.events(DEMO)[0]["tenant"] == "demo"
    await desk.event("screen.device.online", device_id="dev123456", zone_key="lobby")
    await desk.tick(1)
    assert desk.said(DEMO) == ["admin.alert.opened", "admin.alert.recovered"]


@pytest.mark.parametrize("gone", ["screen.device.revoked", "screen.device.released"])
async def test_a_dark_screen_revoked_or_released_recovers(gone: str) -> None:
    desk = Desk()
    desk.live()
    await desk.event("screen.device.offline", device_id="dev1", zone_key="lobby")
    await desk.tick(3)
    await desk.event(gone, device_id="dev1", actor_user_id="u_1")
    assert "screen:dev1" not in await desk.store.facts("demo")
    await desk.tick(10 / 60)
    assert desk.said(DEMO) == ["admin.alert.opened", "admin.alert.recovered"]


async def test_a_dark_screen_assigned_elsewhere_follows_or_unassigned_goes() -> None:
    desk = Desk()
    await desk.event("screen.device.offline", device_id="dev1", zone_key="main")
    await desk.event("screen.device.assigned", device_id="dev1", zone_key="lobby", mirror_of=None)
    fact = (await desk.store.facts("demo"))["screen:dev1"]
    assert (fact.ok, fact.zone, fact.name) == (False, "lobby", "Screen dev1 in Lobby")
    assert fact.since == T0  # still dark since it went dark
    await desk.event("screen.device.assigned", device_id="dev1", zone_key=None, mirror_of=None)
    assert "screen:dev1" not in await desk.store.facts("demo")
    await desk.event("screen.device.assigned", device_id="dev2", zone_key="main", mirror_of=None)
    assert "screen:dev2" not in await desk.store.facts("demo")  # no fact to move


async def test_a_draft_event_keeps_its_incidents() -> None:
    desk = Desk()  # demo is not live
    await desk.event("screen.device.offline", device_id="dev1", zone_key="lobby")
    await desk.tick(3)
    assert desk.said(DEMO) == ["admin.alert.opened (kept)"]
    open_ = await desk.store.open_incidents("demo")
    assert open_["screen:dev1"].told_at is None


async def test_quiet_hours_hold_an_event_s_reminders() -> None:
    desk = Desk()
    desk.live()
    await desk.event(
        "bot.client.changed", status="failed", error_code="token_invalid", since=T0.isoformat()
    )
    await desk.tick(1)
    assert desk.events(DEMO)[0]["data"]["title"] == "The Discord bot is offline"
    desk.others.quiet_events.add("demo")
    await desk.tick(31)
    assert desk.said(DEMO) == ["admin.alert.opened"]
    desk.others.quiet_events.clear()
    await desk.tick(1)
    assert desk.said(DEMO) == ["admin.alert.opened", "admin.alert.reminded"]


async def test_three_dark_screens_of_one_zone_are_one_incident() -> None:
    desk = Desk()
    desk.live()
    for device in ("aaa111", "bbb222", "ccc333"):
        await desk.event("screen.device.offline", device_id=device, zone_key="main")
    await desk.tick(2)
    events = desk.events(DEMO)
    assert [e["data"]["subject"] for e in events] == ["zone:main"]
    assert events[0]["data"]["title"] == "3 screens in Main hall are dark"


async def test_a_stuck_screen_and_a_kind_switched_off() -> None:
    desk = Desk()
    desk.live()
    await desk.event(
        "screen.device.playing_changed", device_id="dev9", zone_key="main", now_playing=None
    )
    await desk.tick(1)
    assert desk.events(DEMO)[0]["data"]["kind"] == "screen_stuck"
    off = Desk()
    off.live()
    off.settings["demo"] = {"alerts_screen_dark": False}
    await off.event("screen.device.offline", device_id="dev1", zone_key="main")
    await off.tick(10)
    assert off.said(DEMO) == []


async def test_ack_and_mute_are_emitted_and_audited() -> None:
    desk = Desk()
    desk.live(ends_at=T0 + timedelta(hours=10))
    await desk.event("screen.device.offline", device_id="dev1", zone_key="main")
    await desk.tick(2)
    inc = next(iter((await desk.store.open_incidents("demo")).values()))
    acked = await desk.engine.ack("demo", inc.id, "u_01a2-b3", "on my way")
    assert acked.acked_by == "u_01a2-b3"
    assert desk.events(DEMO)[-1]["type"] == "admin.alert.acked"
    until = desk.now + timedelta(hours=1)
    muted = await desk.engine.mute("demo", inc.id, until, "u_2", "cable")
    assert muted.muted_until == until
    assert list(await desk.store.mutes("demo", desk.now)) == ["screen:dev1"]
    await desk.engine.mute("demo", inc.id, None, "u_2", None)
    assert await desk.store.mutes("demo", desk.now) == {}
    assert [a[2] for a in desk.audits] == [
        "admin.alert.acked",
        "admin.alert.muted",
        "admin.alert.unmuted",
    ]
    assert desk.audits[0][:2] == ("demo", "u_01a2-b3")
    with pytest.raises(KitError):
        await desk.engine.ack("demo", "nope", "u_1", None)
    with pytest.raises(KitError):
        await desk.engine.ack("other", inc.id, "u_1", None)  # another event's incident


def test_mute_choices_end() -> None:
    now = datetime(2026, 12, 20, 23, 0, tzinfo=UTC)
    assert mute_until("15m", now, "UTC", None) == now + timedelta(minutes=15)
    assert mute_until("until_0600", now, "Europe/Helsinki", None) == datetime(
        2026, 12, 21, 4, 0, tzinfo=UTC
    )
    ends = now + timedelta(hours=5)
    assert mute_until("event_end", now, "UTC", ends) == ends
    for choice, end in (("event_end", None), ("forever", None)):
        with pytest.raises(MuteRefused):
            mute_until(choice, now, "UTC", end)


async def test_storage_nearly_full_from_the_read() -> None:
    desk = Desk()
    desk.live()
    desk.others.used["demo"] = (92, 100)
    await desk.engine.reconcile_storage()
    await desk.tick()
    assert desk.events(DEMO)[0]["data"]["title"] == "Storage is 92% full"
    desk.others.used["demo"] = (50, 100)
    await desk.engine.reconcile_storage()
    await desk.tick(1)
    assert desk.said(DEMO) == ["admin.alert.opened", "admin.alert.recovered"]


async def test_a_deleted_event_forgets_its_alerts() -> None:
    desk = Desk()
    await desk.event("screen.device.offline", device_id="dev1", zone_key="main")
    gone = Event(
        id="x",
        type="tenants.tenant.deleted",
        version=1,
        time=T0.isoformat(),
        source="tenants",
        data={"tenant_id": "demo"},
        tenant=None,
    )
    await on_tenants_event(gone, desk.store)
    assert await desk.store.facts("demo") == {}


async def test_only_the_lease_holder_runs_the_engine(monkeypatch: pytest.MonkeyPatch) -> None:
    rounds: list[str] = []

    class Held:
        def __init__(self, held: bool) -> None:
            self.held = held

        async def hold(self) -> bool:
            return self.held

        async def release(self) -> None:
            rounds.append("released")

    async def tick() -> None:
        rounds.append("tick")

    async def storage() -> None:
        rounds.append("storage")

    async def sweep() -> int:
        rounds.append("sweep")
        raise SystemExit  # stop after one round

    async def no_sleep(_: float) -> None:
        rounds.append("slept")
        raise SystemExit

    monkeypatch.setattr("asyncio.sleep", no_sleep)
    with pytest.raises(SystemExit):
        await alert_lease.run(Held(False), tick, storage, sweep)
    assert rounds == ["slept", "released"]
    rounds.clear()
    with pytest.raises(SystemExit):
        await alert_lease.run(Held(True), tick, storage, sweep)
    assert rounds == ["tick", "storage", "sweep", "released"]
