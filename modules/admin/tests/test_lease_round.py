"""One round of the one engine (engine_wiring.lease_round, #1411): the alerts tick every round,
and the fixes and the reminders (#1602) run beside them, each one round at a time. A restart takes
up to 40 s, and a reminders round asks tenants and the readiness of every due event, so either
inside the lease round would stall the alert ticks and let the 30 s lease run out."""

from __future__ import annotations

import asyncio
from typing import Any

from lanstage_admin.engine_wiring import OwnRounds, lease_round


class Alerts:
    def __init__(self) -> None:
        self.ticks = 0

    async def tick(self, check: Any) -> None:
        self.ticks += 1


class SlowFixes:
    def __init__(self) -> None:
        self.started = 0
        self.go = asyncio.Event()

    async def tick(self) -> None:
        self.started += 1
        await self.go.wait()


class Watch:
    latest = None


class Reminders:
    def __init__(self, broken: bool = False, slow: bool = False) -> None:
        self.rounds = 0
        self.broken = broken
        self.go = asyncio.Event()
        if not slow:
            self.go.set()

    async def round(self) -> None:
        self.rounds += 1
        await self.go.wait()
        if self.broken:
            raise RuntimeError("tenants went away")


def own() -> tuple[OwnRounds, OwnRounds]:
    return OwnRounds("fixes"), OwnRounds("reminders")


async def test_a_slow_fixes_round_never_holds_the_alert_ticks() -> None:
    alerts, fixes, (rounds, later) = Alerts(), SlowFixes(), own()
    reminders = Reminders()
    for _ in range(3):
        await asyncio.wait_for(lease_round(alerts, fixes, Watch(), rounds, reminders, later), 1)  # type: ignore[arg-type]
        await asyncio.sleep(0)
    assert alerts.ticks == 3
    assert fixes.started == 1  # one fixes round at a time
    fixes.go.set()
    await asyncio.sleep(0)
    await lease_round(alerts, fixes, Watch(), rounds, reminders, later)  # type: ignore[arg-type]
    await asyncio.sleep(0)
    assert fixes.started == 2
    fixes.go.set()
    await rounds.stop()
    await later.stop()


async def test_a_failing_fixes_round_is_logged_and_the_next_runs() -> None:
    class Broken:
        calls = 0

        async def tick(self) -> None:
            Broken.calls += 1
            raise RuntimeError("the store went away")

    rounds, later = own()
    for _ in range(2):
        await lease_round(Alerts(), Broken(), Watch(), rounds, Reminders(), later)  # type: ignore[arg-type]
        await asyncio.sleep(0)
    assert Broken.calls == 2
    await rounds.stop()
    await later.stop()


async def test_the_reminders_run_each_round_and_their_trouble_holds_nothing() -> None:
    alerts, reminders, (rounds, later) = Alerts(), Reminders(broken=True), own()
    for _ in range(2):
        await lease_round(alerts, SlowFixes(), Watch(), rounds, reminders, later)  # type: ignore[arg-type]
        await asyncio.sleep(0)
    assert reminders.rounds == 2 and alerts.ticks == 2
    await rounds.stop()
    await later.stop()


async def test_a_slow_reminders_round_never_holds_the_alert_ticks() -> None:
    # Several events due in one minute, each a tenants call (5 s) and a readiness read (2 s).
    alerts, reminders, (rounds, later) = Alerts(), Reminders(slow=True), own()
    for _ in range(3):
        await asyncio.wait_for(
            lease_round(alerts, SlowFixes(), Watch(), rounds, reminders, later),  # type: ignore[arg-type]
            1,
        )
        await asyncio.sleep(0)
    assert alerts.ticks == 3
    assert reminders.rounds == 1  # one reminders round at a time
    reminders.go.set()
    await asyncio.sleep(0)
    await lease_round(alerts, SlowFixes(), Watch(), rounds, reminders, later)  # type: ignore[arg-type]
    await asyncio.sleep(0)
    assert reminders.rounds == 2
    await rounds.stop()
    await later.stop()
