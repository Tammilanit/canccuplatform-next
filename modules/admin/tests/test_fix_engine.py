"""The auto-fix engine end to end (#1304): the alert engine's facts trigger the three rules, which
act through the typed actions; tries, blocks and give-ups are fix rows and timeline entries; a
give-up or a block is an incident of the alert engine, so the window holds its delivery."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any

import httpx
from lanstage_kit import KitError, ServiceIdentity
from test_alert_engine import DEMO, PLATFORM, T0, Desk

from lanstage_admin.fix_clients import FixClients
from lanstage_admin.fix_engine import FixEngine
from lanstage_admin.fix_store import MemoryFixStore
from lanstage_admin.health import Check, Part


@dataclass
class FakeClients(FixClients):
    calls: list[tuple[Any, ...]] = field(default_factory=list)
    running: dict[str, list[str]] = field(default_factory=dict)
    refuse: dict[str, KitError] = field(default_factory=dict)

    def __post_init__(self) -> None:
        super().__init__(
            {m: f"http://{m}" for m in ("ops", "screen", "bot", "moments", "tournament")},
            ServiceIdentity("admin", b"k" * 32),
            httpx.AsyncClient(),
        )

    def _done(self, *call: Any) -> None:
        self.calls.append(call)
        if call[0] in self.refuse:
            raise self.refuse[call[0]]

    async def restart(self, part: str) -> dict[str, Any]:
        self._done("restart", part)
        return {"state": "running"}

    async def screen_command(
        self, tenant: str, device: str, command: str, actor: str | None
    ) -> None:
        self._done("screen", tenant, device, command, actor)

    async def reconnect(self, tenant: str) -> None:
        self._done("reconnect", tenant)

    async def on_air(self, tenant: str) -> list[str]:
        if "on_air" in self.refuse:
            raise self.refuse["on_air"]
        return self.running.get(tenant, [])


class World(Desk):
    def __init__(self) -> None:
        super().__init__()
        self.fix_store = MemoryFixStore()
        self.clients = FakeClients()
        self.fixes = FixEngine(self.fix_store, self.engine, self.clients, lambda: self.now)
        self.engine.extra = self.fixes.facts

    async def round(self, minutes: float = 10 / 60, check: Check | None = None) -> None:
        """One lease round: the alert engine, then the fixes, as alert_lease runs them."""
        self.now += timedelta(minutes=minutes)
        await self.engine.tick(check)
        await self.fixes.tick()

    async def stuck(self, device: str = "dev9") -> None:
        await self.event(
            "screen.device.playing_changed", device_id=device, zone_key="main", now_playing=None
        )

    def results(self, scope: str | None = "demo") -> list[tuple[str, str]]:
        return [(r.action, r.result) for r in self.fix_store.rows.get(scope, [])]


async def test_a_stuck_screen_is_reloaded_once_then_after_the_cooldown() -> None:
    w = World()
    w.live()
    await w.stuck()
    await w.round(0.5)
    assert w.clients.calls == []
    await w.round(1.1)
    assert w.clients.calls == [("screen", "demo", "dev9", "reload", None)]
    await w.round(2)
    assert len(w.clients.calls) == 1
    await w.round(3.2)
    assert len(w.clients.calls) == 2
    assert w.results() == [("reload", "done"), ("reload", "done")]
    [inc] = (await w.store.open_incidents("demo")).values()
    tried = [t for t in inc.timeline if t["what"] == "fix_ran"]
    assert tried[0]["fix"] == "Reload: sent to the screen"


async def test_it_gives_up_with_one_alert_that_follows_the_window() -> None:
    w = World()  # no event live: outside the window, the fixes still run
    await w.stuck()
    await w.round(0.1)
    for _ in range(4):
        await w.round(5.1)
    assert len(w.clients.calls) == 3
    assert w.results()[-1] == ("reload", "gave_up")
    await w.round(0.2)
    opened = [e for e in w.events(DEMO) if e["type"] == "admin.alert.opened"]
    gave_up = [e["data"] for e in opened if e["data"]["kind"] == "fix_gave_up"]
    assert len(gave_up) == 1
    assert gave_up[0]["subject"] == "fix:screen:dev9" and gave_up[0]["deliver"] is False
    # Back: the give-up's incident closes and the rule starts over.
    await w.event(
        "screen.device.playing_changed", device_id="dev9", zone_key="main", now_playing={"id": "x"}
    )
    await w.round(0.2)
    await w.round(1)
    assert (await w.fixes.facts("demo")) == {}


async def test_never_for_a_muted_subject() -> None:
    w = World()
    w.live()
    await w.stuck()
    await w.round(1.2)
    [inc] = (await w.store.open_incidents("demo")).values()
    w.clients.calls.clear()
    await w.engine.mute("demo", inc.id, w.now + timedelta(hours=1), "u_crew", None)
    for _ in range(3):
        await w.round(6)
    assert w.clients.calls == []


async def test_a_refused_token_is_never_reconnected_and_a_shared_bot_is_left_alone() -> None:
    w = World()
    w.live()
    await w.event(
        "bot.client.changed", status="failed", error_code="token_invalid", since=T0.isoformat()
    )
    await w.round(2)
    await w.round(2)
    assert w.clients.calls == []
    await w.event(
        "bot.client.changed", status="failed", error_code="gateway_closed", since=w.now.isoformat()
    )
    w.clients.refuse["reconnect"] = KitError("shared", status=409, code="shared_client")
    await w.round(1.2)
    await w.round(3)
    await w.round(3)
    assert w.clients.calls == [("reconnect", "demo")]
    assert await w.fixes.facts("demo") == {}


def down(part: str = "screen") -> Check:
    return Check(T0, (Part(part, "down", detail="connect refused"), Part("bot", "ok")))


async def platform_rounds(w: World, n: int, minutes: float) -> None:
    for _ in range(n):
        w.now += timedelta(minutes=minutes)
        await w.engine.tick(Check(w.now, down().parts))
        await w.fixes.tick()


async def test_a_part_is_restarted_only_with_its_switch_on() -> None:
    w = World()
    await platform_rounds(w, 20, 0.2)
    assert w.clients.calls == []
    await w.fix_store.set_switch("restart_down_part:screen", True, "u_super", w.now)
    await platform_rounds(w, 12, 0.2)
    assert w.clients.calls == [("restart", "screen")]
    assert w.results(None) == [("restart", "done")]


async def test_a_restart_waits_while_an_event_runs_live_work_and_says_so_once() -> None:
    w = World()
    w.live()
    w.clients.running["demo"] = ["a takeover: Opening film"]
    await w.fix_store.set_switch("restart_down_part:screen", True, "u_super", w.now)
    await platform_rounds(w, 20, 0.2)
    assert w.clients.calls == []
    assert w.results(None) == [("restart", "blocked")]
    blocked = w.fix_store.rows[None][0].detail
    assert blocked == "Demo Event: a takeover: Opening film"
    kinds = [e["data"]["kind"] for e in w.events(PLATFORM) if e["type"] == "admin.alert.opened"]
    assert kinds.count("fix_blocked") == 1
    [part] = [i for i in (await w.store.open_incidents(None)).values() if i.kind == "part_down"]
    assert part.state == "down"  # the block is an entry, never a state change (legacy P4)
    assert [t["what"] for t in part.timeline].count("fix_blocked") == 1
    w.clients.running["demo"] = []
    await platform_rounds(w, 1, 0.2)
    assert w.clients.calls == [("restart", "screen")]


async def test_an_unread_guard_blocks_an_automatic_restart() -> None:
    w = World()
    w.live()
    w.clients.refuse["on_air"] = KitError("x", status=503, code="moments_unavailable")
    await w.fix_store.set_switch("restart_down_part:screen", True, "u_super", w.now)
    await platform_rounds(w, 20, 0.2)
    assert w.clients.calls == []
    assert "could not be read" in w.fix_store.rows[None][0].detail
