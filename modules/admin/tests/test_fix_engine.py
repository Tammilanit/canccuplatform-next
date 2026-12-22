"""The auto-fix engine end to end (#1304): the alert engine's facts trigger the three rules, which
act through the typed actions; tries, blocks and give-ups are fix rows and timeline entries; a
give-up or a block is an incident of the alert engine, so the window holds its delivery."""

from __future__ import annotations

from dataclasses import replace
from datetime import timedelta

from fakes import FakeClients
from lanstage_kit import KitError
from test_alert_engine import DEMO, PLATFORM, T0, Desk

from lanstage_admin.fix_engine import FixEngine
from lanstage_admin.fix_store import FixRow, MemoryFixStore
from lanstage_admin.health import Check, Part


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


async def platform_rounds(w: World, n: int, minutes: float, part: str = "screen") -> None:
    for _ in range(n):
        w.now += timedelta(minutes=minutes)
        await w.engine.tick(Check(w.now, down(part).parts))
        await w.fixes.tick()


async def test_a_part_is_restarted_only_with_its_switch_on() -> None:
    w = World()
    await platform_rounds(w, 20, 0.2)
    assert w.clients.calls == []
    await w.fix_store.set_switch("restart_down_part:screen", True, "u_super", w.now)
    await platform_rounds(w, 12, 0.2)
    assert w.clients.calls == [("restart", "screen")]
    assert w.results(None) == [("restart", "done")]


async def test_screen_s_render_pool_is_never_restarted() -> None:
    """It is a health part without the `lanstage.part` label: the sidecar cannot restart it, so
    its switch is never read and an outage never runs failing tries (contracts/ops.md)."""
    w = World()
    await w.fix_store.set_switch("restart_down_part:screen-render", True, "u_super", w.now)
    await platform_rounds(w, 30, 0.2, part="screen-render")
    assert w.clients.calls == []
    assert w.results(None) == []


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


async def test_a_down_moments_is_restarted_although_its_own_read_fails() -> None:
    """Restarting the part the guard reads cannot drop more than its outage already did: its
    own read is left out, the other part's still holds the restart."""
    w = World()
    w.live()
    w.clients.unread = {"moments"}
    await w.fix_store.set_switch("restart_down_part:moments", True, "u_super", w.now)
    await platform_rounds(w, 25, 0.2, part="moments")
    assert w.clients.calls == [("restart", "moments")]
    w.clients.unread = {"tournament"}
    await w.fix_store.set_switch("restart_down_part:screen", True, "u_super", w.now)
    await platform_rounds(w, 12, 0.2)
    assert ("restart", "screen") not in w.clients.calls


async def test_a_try_left_running_by_a_dead_admin_is_closed_by_a_later_round() -> None:
    w = World()
    w.live()
    left = FixRow("fx0", w.now, "screen:dev9", "dev9", "reload", "running", "reload_stuck_screen")
    await w.fix_store.add("demo", left)
    await w.fix_store.add(None, replace(left, id="fx1", subject="part:bot", action="restart"))
    await w.round(6)
    assert w.results() == [("reload", "failed")]
    assert w.results(None) == [("restart", "failed")]


async def test_an_unexpected_error_fails_its_try_and_never_holds_the_events_fixes() -> None:
    """A module answering 200 without JSON is no KitError: the try is failed, not left running,
    and the events' fixes still run in the same round."""
    w = World()
    w.live()
    w.clients.refuse["restart"] = ValueError("Expecting value")
    await w.fix_store.set_switch("restart_down_part:screen", True, "u_super", w.now)
    await platform_rounds(w, 25, 0.2)
    assert w.results(None) and set(w.results(None)) == {("restart", "failed")}
    w.clients.refuse["restart"] = RuntimeError("the store went away")
    w.fix_store.rows[None] = []
    await w.stuck()
    w.now += timedelta(minutes=6)
    await platform_rounds(w, 8, 0.2)
    assert ("screen", "demo", "dev9", "reload", None) in w.clients.calls
