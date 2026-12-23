"""A part switched off for the event raises nothing (#745, #1383): with Screens off an unplugged
screen is no incident, no alert and nothing in Needs you; with the Discord bot off the bot's facts
neither. An incident open when the part goes off rests, hidden, and shows again if it still holds
when the part is back on."""

from __future__ import annotations

from datetime import timedelta

from lanstage_kit.rights import Session
from test_alert_engine import DEMO, T0, Desk

from lanstage_admin.alert_facts import part_of
from lanstage_admin.home_routes import needs_of

HEALTH = Session("u1", "Mira", frozenset({"admin.health.read"}), T0 + timedelta(days=1))


def switch(desk: Desk, *off: str) -> None:
    async def parts_off(tenant: str) -> tuple[str, ...]:
        return off if tenant == "demo" else ()

    desk.engine.off = parts_off


async def needs(desk: Desk, off: tuple[str, ...] = ()) -> list[str]:
    found = await needs_of(desk.engine, HEALTH, "demo", None, "UTC", off)
    return [n.title for n in found or []]


def test_each_subject_names_its_part() -> None:
    assert part_of("screen:dev1") == "screen"
    assert part_of("zone:main") == "screen"
    assert part_of("bot") == "bot"
    assert part_of("fix:screen:dev1") == "screen"
    assert part_of("storage") is None
    assert part_of("part:agenda") is None


async def test_a_dark_screen_raises_nothing_while_screens_is_off() -> None:
    desk = Desk()
    desk.live()
    switch(desk, "screen")
    await desk.event("screen.device.offline", device_id="dev1", zone_key="main")
    await desk.tick(5)
    assert desk.said(DEMO) == []
    assert await desk.store.open_incidents("demo") == {}
    assert await needs(desk, ("screen",)) == []
    switch(desk)  # on again, the screen still dark: now it is the event's trouble
    await desk.tick(1)
    assert desk.said(DEMO) == ["admin.alert.opened"]
    assert list(await desk.store.open_incidents("demo")) == ["screen:dev1"]


async def test_an_open_incident_rests_while_its_part_is_off() -> None:
    desk = Desk()
    desk.live()
    await desk.event("screen.device.offline", device_id="dev1", zone_key="main")
    await desk.tick(5)
    assert desk.said(DEMO) == ["admin.alert.opened"]
    shown = await needs(desk)
    assert len(shown) == 1 and "dark" in shown[0]
    switch(desk, "screen")
    await desk.tick(60)  # no reminder, no "back", nothing in Needs you
    assert desk.said(DEMO) == ["admin.alert.opened"]
    assert await needs(desk, ("screen",)) == []
    switch(desk)
    await desk.tick(10 / 60)
    assert await needs(desk) == shown  # it still holds: it shows again
    assert "admin.alert.recovered" not in desk.said(DEMO)


async def test_an_incident_over_while_off_closes_once_the_part_is_back() -> None:
    desk = Desk()
    desk.live()
    await desk.event("screen.device.offline", device_id="dev1", zone_key="main")
    await desk.tick(5)
    switch(desk, "screen")
    await desk.event("screen.device.online", device_id="dev1", zone_key="main")
    await desk.tick(5)
    assert desk.said(DEMO) == ["admin.alert.opened"]
    switch(desk)
    await desk.tick(10 / 60)
    assert desk.said(DEMO) == ["admin.alert.opened", "admin.alert.recovered"]


async def test_the_bot_raises_nothing_while_it_is_off() -> None:
    desk = Desk()
    desk.live()
    switch(desk, "bot")
    since = (desk.now - timedelta(minutes=5)).isoformat()
    await desk.event("bot.client.changed", status="failed", error_code="token_invalid", since=since)
    await desk.tick(5)
    assert desk.said(DEMO) == []
    assert await needs(desk, ("bot",)) == []


async def test_the_other_parts_still_raise_while_one_is_off() -> None:
    desk = Desk()
    desk.live()
    switch(desk, "bot")
    await desk.event("screen.device.offline", device_id="dev1", zone_key="main")
    await desk.tick(5)
    assert desk.said(DEMO) == ["admin.alert.opened"]


async def test_alerts_go_on_while_the_switches_cannot_be_read() -> None:
    """A tenants module that does not answer switches nothing off: an alert is never lost to it."""
    desk = Desk()
    desk.live()

    async def broken(tenant: str) -> tuple[str, ...]:
        raise ConnectionError("tenants went away")

    desk.engine.off = broken
    await desk.event("screen.device.offline", device_id="dev1", zone_key="main")
    await desk.tick(5)
    assert desk.said(DEMO) == ["admin.alert.opened"]
