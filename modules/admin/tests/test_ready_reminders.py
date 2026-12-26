"""The reminders before the doors open (#1602; the hardening plan's U5): in Discord, by the way
the crew alerts go, a week before, the day before at noon in the event's zone and two hours
before the doors; only with something left, only for a draft, only with the bot connected; at
most once per doors' time, also after a restart; one more than an hour late is dropped."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

from fake_readiness import check
from lanstage_kit import Bus as KitBus
from lanstage_kit import Event
from lanstage_kit.readiness import parse_readiness
from lanstage_kit.testing import MemoryStreamStore

from lanstage_admin.ready_reads import Readiness
from lanstage_admin.ready_reminders import (
    Draft,
    MemoryReminderStore,
    ReadyReminders,
    due_times,
)

ZONE = "Europe/Helsinki"
# Sat 14 Nov 2026, 12:00 in Helsinki (UTC+2).
DOORS = datetime(2026, 11, 14, 10, 0, tzinfo=UTC)


class Bus(KitBus):
    def __init__(self) -> None:
        super().__init__(MemoryStreamStore(), "admin")
        self.sent: list[Event] = []
        self.down = False

    async def send(self, event: Event) -> None:
        if self.down:
            raise ConnectionError("the bus is away")
        self.sent.append(event)


def readiness(*, bot: bool = True, left: Sequence[str] = ("screen.zones",)) -> Readiness:
    checks = [
        check("bot.discord", "Discord", ready=bot, severity="serious"),
        check("screen.zones", "screens", ready="screen.zones" not in left),
        check("pizza.menu", "food menu", ready="pizza.menu" not in left),
    ]
    return Readiness(tuple(parse_readiness({"checks": checks}) or ()))


class World:
    def __init__(self) -> None:
        self.now = DOORS - timedelta(days=30)
        self.drafts = [Draft("demo", DOORS, ZONE)]
        self.ready: Readiness | None = readiness()
        self.bus = Bus()
        self.store = MemoryReminderStore()
        self.asked: list[str] = []
        self.reminders = self.engine()

    def engine(self) -> ReadyReminders:
        async def drafts() -> list[Draft]:
            return self.drafts

        async def read(tenant: str) -> Readiness | None:
            self.asked.append(tenant)
            return self.ready

        return ReadyReminders(drafts, read, self.store, self.bus, lambda: self.now)

    async def at(self, when: datetime) -> list[str]:
        """The reminders sent by a tick at `when`."""
        self.now = when
        before = len(self.bus.sent)
        await self.reminders.tick()
        return [e.data["reminder"] for e in self.bus.sent[before:]]


def test_the_three_times_in_the_events_zone() -> None:
    times = due_times(DOORS, ZONE)
    # Noon in Helsinki is 10:00 UTC in November.
    assert times == {
        "week": datetime(2026, 11, 7, 10, 0, tzinfo=UTC),
        "day": datetime(2026, 11, 13, 10, 0, tzinfo=UTC),
        "hours": datetime(2026, 11, 14, 8, 0, tzinfo=UTC),
    }
    # Doors just after midnight: the day before is still the calendar day before.
    late = datetime(2026, 11, 13, 22, 30, tzinfo=UTC)  # 00:30 on Sat in Helsinki
    assert due_times(late, ZONE)["day"] == datetime(2026, 11, 13, 10, 0, tzinfo=UTC)


async def test_each_is_sent_at_its_time_and_names_what_is_left() -> None:
    w = World()
    assert await w.at(datetime(2026, 11, 7, 9, 59, tzinfo=UTC)) == []
    assert await w.at(datetime(2026, 11, 7, 10, 0, tzinfo=UTC)) == ["week"]
    assert await w.at(datetime(2026, 11, 7, 10, 1, tzinfo=UTC)) == []
    assert await w.at(datetime(2026, 11, 13, 10, 0, tzinfo=UTC)) == ["day"]
    assert await w.at(datetime(2026, 11, 14, 8, 0, tzinfo=UTC)) == ["hours"]
    event = w.bus.sent[-1]
    assert event.type == "admin.ready.reminded" and event.tenant == "demo"
    assert event.data == {
        "reminder": "hours",
        "due_at": datetime(2026, 11, 14, 8, 0, tzinfo=UTC).isoformat(),
        "doors_at": DOORS.isoformat(),
        "time_zone": ZONE,
        "left": [{"id": "screen.zones", "text": "Screens is not ready", "severity": "minor"}],
        "ready": 2,
        "checked": 3,
    }


async def test_nothing_left_sends_nothing() -> None:
    w = World()
    w.ready = readiness(left=())
    assert await w.at(datetime(2026, 11, 7, 10, 0, tzinfo=UTC)) == []
    # Something breaks within the hour: the week's reminder still goes.
    w.ready = readiness(left=("pizza.menu",))
    assert await w.at(datetime(2026, 11, 7, 10, 30, tzinfo=UTC)) == ["week"]


async def test_the_bot_not_connected_or_off_sends_nothing() -> None:
    w = World()
    w.ready = readiness(bot=False)
    assert await w.at(datetime(2026, 11, 7, 10, 0, tzinfo=UTC)) == []
    w.ready = None  # the bot switched off at the event
    assert await w.at(datetime(2026, 11, 7, 10, 5, tzinfo=UTC)) == []
    without_bot = parse_readiness({"checks": [check("screen.zones", "s", ready=False)]}) or []
    w.ready = Readiness(tuple(without_bot))
    # The bot did not answer: it cannot be known to be connected.
    assert await w.at(datetime(2026, 11, 7, 10, 10, tzinfo=UTC)) == []


async def test_a_live_or_archived_event_is_not_listed_and_gets_nothing() -> None:
    w = World()
    w.drafts = []
    assert await w.at(datetime(2026, 11, 7, 10, 0, tzinfo=UTC)) == []
    assert w.asked == []


async def test_moving_the_doors_moves_the_reminders() -> None:
    w = World()
    assert await w.at(datetime(2026, 11, 13, 10, 0, tzinfo=UTC)) == ["day"]
    # The doors move a day later: a new day before, sent again for the new doors' time.
    w.drafts = [Draft("demo", DOORS + timedelta(days=1), ZONE)]
    assert await w.at(datetime(2026, 11, 13, 10, 5, tzinfo=UTC)) == []
    assert await w.at(datetime(2026, 11, 14, 10, 0, tzinfo=UTC)) == ["day"]
    assert w.bus.sent[-1].data["doors_at"] == (DOORS + timedelta(days=1)).isoformat()


async def test_sent_once_also_after_a_restart() -> None:
    w = World()
    assert await w.at(datetime(2026, 11, 7, 10, 0, tzinfo=UTC)) == ["week"]
    w.reminders = w.engine()  # a new container, the same store
    assert await w.at(datetime(2026, 11, 7, 10, 2, tzinfo=UTC)) == []


async def test_a_send_the_bus_refused_goes_with_the_same_id_on_a_later_tick() -> None:
    w = World()
    w.bus.down = True
    assert await w.at(datetime(2026, 11, 7, 10, 0, tzinfo=UTC)) == []
    w.bus.down = False
    w.reminders = w.engine()
    assert await w.at(datetime(2026, 11, 7, 10, 1, tzinfo=UTC)) == ["week"]
    assert await w.at(datetime(2026, 11, 7, 10, 2, tzinfo=UTC)) == []
    assert await w.store.unsent("demo", w.now - timedelta(hours=1)) == []


async def test_one_more_than_an_hour_late_is_dropped() -> None:
    w = World()
    assert await w.at(datetime(2026, 11, 7, 11, 0, tzinfo=UTC)) == ["week"]  # an hour late: sent
    w2 = World()
    assert await w2.at(datetime(2026, 11, 7, 11, 1, tzinfo=UTC)) == []  # past the hour: dropped
    w3 = World()
    w3.bus.down = True
    await w3.at(datetime(2026, 11, 7, 10, 0, tzinfo=UTC))
    w3.bus.down = False
    # Kept but not sent until past the hour: dropped too.
    assert await w3.at(datetime(2026, 11, 7, 11, 1, tzinfo=UTC)) == []


async def test_an_event_without_doors_gets_nothing() -> None:
    w = World()
    w.drafts = [Draft("demo", None, ZONE)]
    assert await w.at(datetime(2026, 11, 7, 10, 0, tzinfo=UTC)) == []
    assert w.asked == []


async def test_the_drafts_come_from_tenants_and_none_while_it_is_away() -> None:
    import httpx
    from lanstage_kit import ServiceIdentity

    from lanstage_admin.alert_clients import OtherParts

    answer: dict[str, object] = {
        "tenants": [
            {"tenant_id": "demo", "name": "Demo", "starts_at": DOORS.isoformat(),
             "ends_at": None, "time_zone": ZONE},
            {"tenant_id": "later", "name": "Later", "starts_at": None, "ends_at": None,
             "time_zone": "UTC"},
        ]
    }  # fmt: skip
    asked: list[str] = []

    def reply(request: httpx.Request) -> httpx.Response:
        asked.append(str(request.url.params.get("status")))
        return httpx.Response(200, json=answer) if answer else httpx.Response(503)

    http = httpx.AsyncClient(transport=httpx.MockTransport(reply))
    identity = ServiceIdentity("admin", b"k" * 32)
    others = OtherParts("http://tenants", "http://agenda", identity, http, lambda: DOORS)
    assert await others.drafts() == [Draft("demo", DOORS, ZONE), Draft("later", None, "UTC")]
    assert asked == ["draft"]
    answer.clear()
    assert await others.drafts() == []


async def test_a_refused_send_is_not_retried_for_doors_that_moved_or_were_cleared() -> None:
    w = World()
    w.bus.down = True
    assert await w.at(datetime(2026, 11, 14, 8, 0, tzinfo=UTC)) == []
    w.bus.down = False
    # The doors move an hour later: the old "in 2 hours, at 12:00" is old news, never sent.
    moved = DOORS + timedelta(hours=1)
    w.drafts = [Draft("demo", moved, ZONE)]
    assert await w.at(datetime(2026, 11, 14, 8, 30, tzinfo=UTC)) == []
    assert await w.store.unsent("demo", w.now - timedelta(hours=1)) == []
    # The new doors' time gets its own reminder.
    assert await w.at(datetime(2026, 11, 14, 9, 0, tzinfo=UTC)) == ["hours"]
    assert w.bus.sent[-1].data["doors_at"] == moved.isoformat()

    w2 = World()
    w2.bus.down = True
    await w2.at(datetime(2026, 11, 14, 8, 0, tzinfo=UTC))
    w2.bus.down = False
    w2.drafts = [Draft("demo", None, ZONE)]
    assert await w2.at(datetime(2026, 11, 14, 8, 30, tzinfo=UTC)) == []
    assert await w2.store.unsent("demo", w2.now - timedelta(hours=1)) == []


async def test_a_refused_send_is_not_retried_once_everything_is_ready() -> None:
    w = World()
    w.bus.down = True
    assert await w.at(datetime(2026, 11, 14, 8, 0, tzinfo=UTC)) == []
    w.bus.down = False
    w.ready = readiness(left=())
    assert await w.at(datetime(2026, 11, 14, 8, 30, tzinfo=UTC)) == []
    assert await w.store.unsent("demo", w.now - timedelta(hours=1)) == []
