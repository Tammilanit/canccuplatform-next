"""The fix store, its memory twin and Postgres alike: the log, the tries a rule counts, its tracks,
the switches, and on Postgres row-level security between events. Postgres runs when
LANSTAGE_DATABASE_URL is set, as test_store_pg.py does."""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
from lanstage_kit.testing import require_test_database_url

from lanstage_admin.db import PgStore
from lanstage_admin.fix_db import PgFixStore
from lanstage_admin.fix_rules import Track
from lanstage_admin.fix_store import FixRow, FixStore, MemoryFixStore, switch_on

URL = os.environ.get("LANSTAGE_DATABASE_URL")
T0 = datetime(2026, 12, 20, 20, 0, tzinfo=UTC)
TABLES = (
    "admin_fixes, admin_fix_tracks, admin_platform_fixes, admin_platform_fix_tracks,"
    " admin_platform_fix_switches, admin_alert_tenants"
)


@pytest.fixture(params=["memory", "postgres"])
async def store(request: pytest.FixtureRequest) -> AsyncIterator[FixStore]:
    if request.param == "memory":
        yield MemoryFixStore()
        return
    if not URL:
        pytest.skip("LANSTAGE_DATABASE_URL not set")
    await require_test_database_url(URL)
    settings = await PgStore.connect(URL)
    async with settings.pool.acquire() as conn:  # the login role: RLS does not bind it
        await conn.execute(f"TRUNCATE {TABLES}")
    yield PgFixStore(settings.pool)
    await settings.close()


def row(n: int, minutes: int, **over: object) -> FixRow:
    base = FixRow(f"fx{n}", T0 + timedelta(minutes=minutes), "screen:a", "Lobby", "reload", "done")
    return FixRow(**{**base.__dict__, **over})


@pytest.mark.parametrize("scope", ["demo", None])
async def test_the_log_newest_first_and_a_finished_try(store: FixStore, scope: str | None) -> None:
    await store.add(scope, row(1, 0, rule="reload_stuck_screen", result="running"))
    await store.add(scope, row(2, 5, actor_user_id="u_1", action="identify"))
    await store.finish(scope, "fx1", "done", "back in 9 s")
    log = await store.log(scope, T0)
    assert [(r.id, r.result, r.detail, r.automatic) for r in log] == [
        ("fx2", "done", "", False),
        ("fx1", "done", "back in 9 s", True),
    ]
    assert log[0].actor_user_id == "u_1" and log[0].name == "Lobby"
    assert await store.log(scope, T0 + timedelta(minutes=1)) == log[:1]


@pytest.mark.parametrize("scope", ["demo", None])
async def test_runs_count_only_a_rules_tries_on_the_subject(
    store: FixStore, scope: str | None
) -> None:
    rule = "reload_stuck_screen"
    await store.add(scope, row(1, 0, rule=rule))
    await store.add(scope, row(2, 1, rule=rule, result="failed"))
    await store.add(scope, row(3, 2, rule=rule, result="gave_up"))
    await store.add(scope, row(4, 3, rule=rule, subject="screen:b"))
    await store.add(scope, row(5, 4, actor_user_id="u_1"))
    runs = await store.runs(scope, rule, "screen:a", T0)
    assert sorted(runs) == [T0, T0 + timedelta(minutes=1)]
    assert await store.runs(scope, rule, "screen:a", T0 + timedelta(seconds=1)) == [
        T0 + timedelta(minutes=1)
    ]


@pytest.mark.parametrize("scope", ["demo", None])
async def test_tracks_are_kept_and_an_empty_one_goes(store: FixStore, scope: str | None) -> None:
    held = Track(T0, None, T0, True)
    await store.save_track(scope, "restart_down_part", "part:screen", held)
    assert await store.tracks(scope) == {("restart_down_part", "part:screen"): held}
    await store.save_track(scope, "restart_down_part", "part:screen", Track())
    assert await store.tracks(scope) == {}


async def test_switches_and_their_defaults(store: FixStore) -> None:
    assert switch_on({}, "reload_stuck_screen") is True
    assert switch_on({}, "restart_down_part", "screen") is False
    await store.set_switch("restart_down_part:screen", True, "u_super", T0)
    await store.set_switch("reconnect_bot", False, "u_super", T0)
    switches = await store.switches()
    assert switch_on(switches, "restart_down_part", "screen") is True
    assert switch_on(switches, "restart_down_part", "bot") is False
    assert switch_on(switches, "reconnect_bot") is False


async def test_a_deleted_event_takes_its_fixes(store: FixStore) -> None:
    await store.add("gone", row(1, 0))
    await store.save_track("gone", "reconnect_bot", "bot", Track(T0))
    await store.forget_tenant("gone")
    assert await store.log("gone", T0) == []
    assert await store.tracks("gone") == {}


async def test_postgres_keeps_events_apart(store: FixStore) -> None:
    if not isinstance(store, PgFixStore):
        pytest.skip("row-level security is Postgres's")
    await store.add("leak-a", row(1, 0))
    await store.save_track("leak-a", "reconnect_bot", "bot", Track(T0))
    assert await store.log("leak-b", T0) == []
    assert await store.tracks("leak-b") == {}


async def test_the_platform_s_fixes_are_swept_after_their_retention(store: FixStore) -> None:
    await store.add(None, row(1, 0))
    await store.add(None, row(2, 60))
    await store.add("demo", row(3, 0))
    assert await store.sweep_platform(T0 + timedelta(minutes=30)) == 1
    assert [r.id for r in await store.log(None, T0)] == ["fx2"]
    assert [r.id for r in await store.log("demo", T0)] == ["fx3"]  # an event's go with the event


@pytest.mark.parametrize("scope", ["demo", None])
async def test_a_try_left_running_is_closed_as_failed(store: FixStore, scope: str | None) -> None:
    """Admin died between the row and its finish: the sweep ends it, and it still counts."""
    await store.add(scope, row(1, 0, rule="reload_stuck_screen", result="running"))
    await store.add(scope, row(2, 8, rule="reload_stuck_screen", result="running"))
    await store.add(scope, row(3, 1))
    assert await store.close_stale(scope, T0 + timedelta(minutes=5)) == 1
    log = {r.id: (r.result, r.detail) for r in await store.log(scope, T0)}
    assert log["fx1"] == ("failed", "admin stopped before it finished")
    assert log["fx2"] == ("running", "") and log["fx3"] == ("done", "")
    assert await store.close_stale(scope, T0 + timedelta(minutes=5)) == 0
    runs = await store.runs(scope, "reload_stuck_screen", "screen:a", T0)
    assert len(runs) == 2
