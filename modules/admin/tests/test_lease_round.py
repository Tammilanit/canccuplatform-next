"""One round of the one engine (engine_wiring.lease_round, #1411): the alerts tick every round,
and the fixes run beside them, one round of fixes at a time; then the reminders (#1602). A restart
takes up to 40 s, so a fixes round that runs inside the lease round would stall the alert ticks
and let the 30 s lease run out."""

from __future__ import annotations

import asyncio
from typing import Any

from lanstage_admin.engine_wiring import FixRounds, lease_round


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
    def __init__(self, broken: bool = False) -> None:
        self.rounds = 0
        self.broken = broken

    async def round(self) -> None:
        self.rounds += 1
        if self.broken:
            raise RuntimeError("tenants went away")


async def test_a_slow_fixes_round_never_holds_the_alert_ticks() -> None:
    alerts, fixes, rounds = Alerts(), SlowFixes(), FixRounds()
    for _ in range(3):
        await asyncio.wait_for(lease_round(alerts, fixes, Watch(), rounds, Reminders()), 1)  # type: ignore[arg-type]
        await asyncio.sleep(0)
    assert alerts.ticks == 3
    assert fixes.started == 1  # one fixes round at a time
    fixes.go.set()
    await asyncio.sleep(0)
    await lease_round(alerts, fixes, Watch(), rounds, Reminders())  # type: ignore[arg-type]
    await asyncio.sleep(0)
    assert fixes.started == 2
    fixes.go.set()
    await rounds.stop()


async def test_a_failing_fixes_round_is_logged_and_the_next_runs() -> None:
    class Broken:
        calls = 0

        async def tick(self) -> None:
            Broken.calls += 1
            raise RuntimeError("the store went away")

    rounds = FixRounds()
    for _ in range(2):
        await lease_round(Alerts(), Broken(), Watch(), rounds, Reminders())  # type: ignore[arg-type]
        await asyncio.sleep(0)
    assert Broken.calls == 2
    await rounds.stop()


async def test_the_reminders_run_each_round_and_their_trouble_holds_nothing() -> None:
    alerts, reminders, rounds = Alerts(), Reminders(broken=True), FixRounds()
    for _ in range(2):
        await lease_round(alerts, SlowFixes(), Watch(), rounds, reminders)  # type: ignore[arg-type]
    assert reminders.rounds == 2 and alerts.ticks == 2
    await rounds.stop()
