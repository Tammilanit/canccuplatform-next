"""The alert engine across rounds: a new engine confirms the parts before it says anything, a
cause or a zone stays one incident until its last member is back, and an event the bus refused
or an audit the tenants module refused is never lost (AGENTS.md, a write that spans two places)."""

from __future__ import annotations

from datetime import timedelta

import pytest
from lanstage_kit import KitError
from test_alert_engine import DEMO, PLATFORM, Desk

from lanstage_admin.alert_kinds import back_title, words
from lanstage_admin.alert_rules import Incident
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


async def platform_down(desk: Desk) -> Incident:
    desk.live()
    for _ in range(3):
        await desk.check(Part("agenda", "down"))
    [inc] = (await desk.store.open_incidents(None)).values()
    return inc


async def test_an_ack_saved_during_a_round_stands() -> None:
    """A person acks while a round steps the same incident: the round's save, read before the
    ack, is refused, and the next round steps the acked incident."""
    desk = Desk()
    inc = await platform_down(desk)
    inner = desk.store.save
    acking: list[bool] = []

    async def save(scope: str | None, incidents: list[Incident]) -> set[str]:
        if scope is None and not acking:
            acking.append(True)
            await desk.engine.ack(None, inc.id, "u_crew", None)
        return await inner(scope, incidents)

    desk.store.save = save  # type: ignore[method-assign]
    await desk.check(Part("agenda", "down"), minutes=31)  # its reminder is due
    await desk.check(Part("agenda", "down"))
    held = await desk.store.incident(None, inc.id)
    assert held is not None and held.acked_by == "u_crew" and held.reminders == 0
    assert desk.said(PLATFORM) == ["admin.alert.opened", "admin.alert.acked"]


async def test_an_ack_read_before_the_close_does_not_reopen_it() -> None:
    desk = Desk()
    inc = await platform_down(desk)
    for _ in range(3):
        await desk.check(Part("agenda", "ok"))
    await desk.check(Part("agenda", "ok"), minutes=0.5)
    assert desk.said(PLATFORM) == ["admin.alert.opened", "admin.alert.recovered"]
    inner = desk.store.incident
    reads: list[str] = []

    async def read(scope: str | None, incident_id: str) -> Incident | None:
        reads.append(incident_id)
        return inc if len(reads) == 1 else await inner(scope, incident_id)  # read while open

    desk.store.incident = read  # type: ignore[method-assign]
    with pytest.raises(KitError) as refused:
        await desk.engine.ack(None, inc.id, "u_crew", None)
    assert (refused.value.status, refused.value.code) == (409, "incident_closed")
    held = await inner(None, inc.id)
    assert held is not None and held.closed_at is not None and held.acked_at is None
    assert desk.said(PLATFORM) == ["admin.alert.opened", "admin.alert.recovered"]


async def test_a_closed_incident_takes_no_ack_mute_or_unmute() -> None:
    desk = Desk()
    inc = await platform_down(desk)
    for _ in range(3):
        await desk.check(Part("agenda", "ok"))
    await desk.check(Part("agenda", "ok"), minutes=0.5)
    audits = len(desk.audits)
    for act in (
        desk.engine.ack(None, inc.id, "u_crew", None),
        desk.engine.mute(None, inc.id, desk.now + timedelta(hours=1), "u_crew", None),
        desk.engine.mute(None, inc.id, None, "u_crew", None),
    ):
        with pytest.raises(KitError) as refused:
            await act
        assert (refused.value.status, refused.value.code) == (409, "incident_closed")
    assert len(desk.audits) == audits and await desk.store.mutes(None, desk.now) == {}
    assert desk.said(PLATFORM) == ["admin.alert.opened", "admin.alert.recovered"]


@pytest.mark.parametrize(
    ("kind", "name", "subject", "parts", "back"),
    [
        ("part_down", "tournament", "part:tournament", (), "Tournament is back"),
        ("part_slow", "agenda", "part:agenda", (), "Run of show is back"),
        ("screen_dark", "Main hall screen 2", "screen:a", (), "Main hall screen 2 is back"),
        ("screen_dark", "Main hall", "zone:a", ("a", "b"), "The screens in Main hall are back"),
        ("screen_stuck", "Lobby screen 3", "screen:b", (), "Lobby screen 3 shows again"),
        ("bot_offline", "Discord bot", "bot", (), "The Discord bot is back"),
        ("storage_nearly_full", "Storage", "storage", (), "Storage has room again"),
        ("part_down", "Postgres", "cause:postgres", ("Run of show",), "Postgres answers again"),
        ("fix_gave_up", "Lobby screen 3", "screen:b", (), "Lobby screen 3 is back"),
    ],
)
def test_a_recovery_is_said_in_the_kind_s_words(
    kind: str, name: str, subject: str, parts: tuple[str, ...], back: str
) -> None:
    assert back_title(kind, name, subject=subject, parts=parts) == back


async def test_one_event_s_failing_storage_read_holds_no_other_s() -> None:
    desk = Desk()
    for tenant in ("aaa", "demo"):
        desk.live(tenant)
        desk.others.used[tenant] = (95, 100)
    settings = desk.engine.settings

    async def failing(tenant: str) -> object:
        if tenant == "aaa":
            raise ConnectionError("tenants went away")
        return await settings(tenant)

    desk.engine.settings = failing  # type: ignore[assignment]
    await desk.engine.reconcile_storage()
    assert "storage" in await desk.store.facts("demo")
    assert await desk.store.facts("aaa") == {}


async def test_an_unmute_with_no_mute_running_changes_nothing() -> None:
    desk = Desk()
    desk.live()
    await desk.event("screen.device.offline", device_id="dev1", zone_key="main")
    await desk.tick(2)
    [inc] = (await desk.store.open_incidents("demo")).values()
    said = desk.said(DEMO)
    unmuted = await desk.engine.mute("demo", inc.id, None, "u_crew", None)
    assert unmuted.muted_until is None and unmuted.timeline == inc.timeline
    assert desk.audits == [] and desk.said(DEMO) == said
