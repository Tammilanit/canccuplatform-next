"""The mover (plan #949 Task 5; Review Focus 1, 2, 5, 6): files reach the bucket checked, a bucket
that is away loses nothing, and the module's last call wins."""

from __future__ import annotations

import asyncio
import os
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from conftest import Env, make_tenant
from storage_helpers import call, give_bucket, items

from lanstage_tenants import mover, timers

TARGET_PATH = "/api/tenants/current/storage/target"

HOST = "alpha.example.org"
PATH = "assets/ab/cd.png"
DATA = b"a photo of the winners" * 100


async def _event(env: Env) -> int:
    await make_tenant(env.db, "alpha", HOST)
    return await give_bucket(env, "alpha", prefix="ev/")


def _local(env: Env, path: str = PATH) -> Path:
    return Path(mover.local_path(env.deps, "alpha", "screen", path))


async def _write_and_offer(env: Env, path: str = PATH, data: bytes = DATA) -> None:
    local = _local(env, path)
    local.parent.mkdir(parents=True, exist_ok=True)
    local.write_bytes(data)
    async with env.module("screen") as c:
        r = await c.post(
            "/internal/tenants/storage/reserve",
            params={"tenant_id": "alpha"},
            json={"module": "screen", "bytes": len(data)},
        )
        assert r.status_code == 200, r.text
    r = await call(
        env, "screen", "offer", "alpha", {"module": "screen", "path": path, "bytes": len(data)}
    )
    assert r.json() == {"moves": True}


async def _count(env: Env) -> int:
    async with env.db.tenant("alpha") as conn:
        value: int = await conn.fetchval(
            "SELECT coalesce(sum(bytes), 0) FROM storage_counts WHERE module = 'screen'"
        )
    return value


async def _make_due(env: Env) -> None:
    async with env.db.tenant("alpha") as conn:
        await conn.execute("UPDATE storage_items SET next_try_at = now() - interval '1 second'")


async def test_pending_file_moves_and_quota_drops(env: Env) -> None:
    await _event(env)
    await _write_and_offer(env)
    assert await _count(env) == len(DATA)
    await mover.run_due(env.deps)
    assert env.bucket.objects == {f"ev/screen/{PATH}": DATA}
    assert not _local(env).exists()
    assert await _count(env) == 0
    [row] = await items(env, "alpha")
    assert row["state"] == "stored"
    assert env.bucket.methods() == ["PUT", "HEAD"]


async def test_unreachable_keeps_local_and_backs_off(env: Env) -> None:
    await _event(env)
    await _write_and_offer(env)
    env.bucket.down = True
    before = datetime.now(UTC)
    await mover.run_due(env.deps)
    [row] = await items(env, "alpha")
    assert _local(env).read_bytes() == DATA and await _count(env) == len(DATA)
    assert (row["attempts"], row["last_error"], row["state"]) == (1, "unreachable", "pending")
    assert row["failing_since"] is not None
    wait = row["next_try_at"] - before
    assert timedelta(seconds=55) < wait < timedelta(seconds=65)
    await _make_due(env)
    await mover.run_due(env.deps)
    [row] = await items(env, "alpha")
    assert timedelta(seconds=115) < row["next_try_at"] - before < timedelta(seconds=125)
    async with env.db.tenant("alpha") as conn:
        await conn.execute("UPDATE storage_items SET attempts = 20, next_try_at = now()")
    await mover.run_due(env.deps)
    [row] = await items(env, "alpha")
    assert row["next_try_at"] - before < timedelta(seconds=3605)
    assert row["attempts"] == 21  # never gives up


async def test_retry_after_bucket_returns_moves_file(env: Env) -> None:
    await _event(env)
    await _write_and_offer(env)
    env.bucket.down = True
    await mover.run_due(env.deps)
    env.bucket.down = False
    await mover.run_due(env.deps)  # not due yet
    assert _local(env).exists()
    await _make_due(env)
    await mover.run_due(env.deps)
    assert not _local(env).exists()
    [row] = await items(env, "alpha")
    assert (row["state"], row["attempts"], row["failing_since"]) == ("stored", 0, None)


async def test_bad_etag_keeps_local_file(env: Env) -> None:
    await _event(env)
    await _write_and_offer(env)
    env.bucket.etag = "0" * 32
    await mover.run_due(env.deps)
    [row] = await items(env, "alpha")
    assert (row["state"], row["last_error"]) == ("pending", "integrity")
    assert _local(env).exists() and await _count(env) == len(DATA)


async def test_short_copy_keeps_local_file(env: Env) -> None:
    await _event(env)
    await _write_and_offer(env)
    env.bucket.size_offset = -1
    await mover.run_due(env.deps)
    [row] = await items(env, "alpha")
    assert (row["state"], row["last_error"]) == ("pending", "integrity")
    assert _local(env).exists()


async def test_delete_during_upload_wins(env: Env) -> None:
    await _event(env)
    await _write_and_offer(env)

    async def forget_during_put(method: str) -> None:
        if method == "PUT":
            r = await call(env, "screen", "forget", "alpha", {"module": "screen", "path": PATH})
            assert r.json() == {"local": True}

    env.bucket.hook = forget_during_put
    await mover.run_due(env.deps)
    env.bucket.hook = None
    assert _local(env).exists()  # the module deletes it, as forget answered local
    assert await _count(env) == len(DATA)  # and releases it itself
    await mover.run_due(env.deps)
    assert env.bucket.objects == {}
    assert await items(env, "alpha") == []


async def test_reoffer_after_delete_uploads_again(env: Env) -> None:
    await _event(env)
    await _write_and_offer(env)
    await mover.run_due(env.deps)
    r = await call(env, "screen", "forget", "alpha", {"module": "screen", "path": PATH})
    assert r.json() == {"local": False}
    await _write_and_offer(env, data=b"new content")
    await mover.run_due(env.deps)
    assert env.bucket.objects == {f"ev/screen/{PATH}": b"new content"}
    [row] = await items(env, "alpha")
    assert row["state"] == "stored"


async def test_deleting_row_removes_object_and_retries_on_failure(env: Env) -> None:
    await _event(env)
    await _write_and_offer(env)
    await mover.run_due(env.deps)
    await call(env, "screen", "forget", "alpha", {"module": "screen", "path": PATH})
    env.bucket.fail["DELETE"] = 500
    await mover.run_due(env.deps)
    [row] = await items(env, "alpha")
    assert (row["state"], row["attempts"], row["last_error"]) == ("deleting", 1, "failed")
    assert env.bucket.objects
    env.bucket.fail.clear()
    await _make_due(env)
    await mover.run_due(env.deps)
    assert env.bucket.objects == {} and await items(env, "alpha") == []


async def test_two_movers_claim_one_row_once(env: Env) -> None:
    await _event(env)
    await _write_and_offer(env)
    await asyncio.gather(mover.run_due(env.deps), mover.run_due(env.deps))
    assert env.bucket.methods().count("PUT") == 1
    [row] = await items(env, "alpha")
    assert row["state"] == "stored"


async def test_retired_target_still_used_for_its_rows(env: Env) -> None:
    await _event(env)
    await _write_and_offer(env)
    await give_bucket(env, "alpha", endpoint="https://other.example.test", prefix="new/")
    await mover.run_due(env.deps)
    assert list(env.bucket.objects) == [f"ev/screen/{PATH}"]
    assert env.bucket.seen[0].host == "bucket.example.test"


async def test_rebinding_name_refused_at_connect(env: Env) -> None:
    await _event(env)
    await _write_and_offer(env)
    env.addresses["bucket.example.test"] = ["10.0.0.5"]  # public at save, private now
    await mover.run_due(env.deps)
    [row] = await items(env, "alpha")
    assert (row["state"], row["last_error"]) == ("pending", "blocked")
    assert env.bucket.seen == [] and _local(env).exists()


async def test_missing_local_file_drops_the_row(env: Env) -> None:
    await _event(env)
    await _write_and_offer(env)
    os.unlink(_local(env))
    await mover.run_due(env.deps)
    assert await items(env, "alpha") == [] and env.bucket.seen == []


async def test_mover_failure_does_not_stop_ip_timers(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    await make_tenant(env.db, "alpha", HOST)
    async with env.db.tenant("alpha") as conn:
        await conn.execute(
            "UPDATE tenants SET ip_check_disabled_until = now() - interval '1 second'"
        )

    async def broken(*_: object, **__: object) -> None:
        raise RuntimeError("bucket stuck")

    monkeypatch.setattr(mover, "run_due", broken)
    await timers.run_due(env.deps)  # does not raise
    async with env.db.tenant("alpha") as conn:
        assert await conn.fetchval("SELECT ip_check_disabled_until FROM tenants") is None


async def test_stale_batch_does_not_drop_a_row_another_container_stored(env: Env) -> None:
    await _event(env)
    await _write_and_offer(env)
    async with env.db.tenant("alpha") as conn:
        stale = await conn.fetchrow("SELECT * FROM storage_items")
    await mover.run_due(env.deps)  # container B moved it and unlinked the local file
    await mover._upload(env.deps, "alpha", stale)  # container A's stale batch reaches it
    [row] = await items(env, "alpha")
    assert row["state"] == "stored"


async def test_stale_delete_spares_a_file_offered_again(env: Env) -> None:
    await _event(env)
    await _write_and_offer(env)
    await mover.run_due(env.deps)
    await call(env, "screen", "forget", "alpha", {"module": "screen", "path": PATH})
    async with env.db.tenant("alpha") as conn:
        stale = await conn.fetchrow("SELECT * FROM storage_items")
    await _write_and_offer(env)  # the same bytes again: the row is pending
    env.bucket.methods().clear()
    await mover._delete(env.deps, "alpha", stale)
    assert "DELETE" not in env.bucket.methods()
    assert env.bucket.objects == {f"ev/screen/{PATH}": DATA}
    [row] = await items(env, "alpha")
    assert row["state"] == "pending"


async def test_switch_to_platform_keeps_waiting_files_here(env: Env) -> None:
    await make_tenant(env.db, "alpha", HOST, admins=("u_admin",))
    target = await give_bucket(env, "alpha", prefix="ev/")
    await _write_and_offer(env)
    async with env.client(HOST) as c:
        r = await c.put(
            TARGET_PATH,
            json={"kind": "platform", "version": target},
            headers=env.rights.sign_in("u_admin"),
        )
        assert r.status_code == 200, r.text
    await mover.run_due(env.deps)
    assert env.bucket.seen == [] and await items(env, "alpha") == []
    assert _local(env).read_bytes() == DATA and await _count(env) == len(DATA)


def _new_bucket(version: int) -> dict[str, object]:
    return {
        "kind": "s3",
        "endpoint": "https://bucket.example.test",
        "region": "eu-north-1",
        "bucket": "events",
        "prefix": "new/",
        "access_key_id": "AKID",
        "secret": "another-secret",
        "version": version,
    }


async def test_new_bucket_takes_waiting_files(env: Env) -> None:
    await make_tenant(env.db, "alpha", HOST, admins=("u_admin",))
    target = await give_bucket(env, "alpha", prefix="ev/")
    await _write_and_offer(env)
    async with env.client(HOST) as c:
        r = await c.put(
            TARGET_PATH, json=_new_bucket(target), headers=env.rights.sign_in("u_admin")
        )
        assert r.status_code == 200, r.text
    await mover.run_due(env.deps)
    assert env.bucket.objects == {f"new/screen/{PATH}": DATA}
    [row] = await items(env, "alpha")
    assert (row["state"], row["target_id"]) == ("stored", r.json()["version"])


async def test_new_bucket_during_an_upload_leaves_nothing_in_the_old_one(env: Env) -> None:
    await make_tenant(env.db, "alpha", HOST, admins=("u_admin",))
    target = await give_bucket(env, "alpha", prefix="ev/")
    await _write_and_offer(env)
    switched: list[int] = []

    async def switch_during_put(method: str) -> None:
        if method == "PUT" and not switched:
            switched.append(0)
            async with env.client(HOST) as c:
                r = await c.put(
                    TARGET_PATH, json=_new_bucket(target), headers=env.rights.sign_in("u_admin")
                )
                assert r.status_code == 200, r.text

    env.bucket.hook = switch_during_put
    await mover.run_due(env.deps)
    env.bucket.hook = None
    assert f"ev/screen/{PATH}" not in env.bucket.objects
    await mover.run_due(env.deps)
    assert env.bucket.objects == {f"new/screen/{PATH}": DATA}


async def test_renewal_sees_another_container_took_a_lapsed_row(env: Env) -> None:
    await _event(env)
    await _write_and_offer(env, "assets/a.png")
    await _write_and_offer(env, "assets/b.png")
    taken: list[object] = []

    async def take_over_b(method: str) -> None:
        # b's claim lapses during a's upload and another container claims it.
        if method == "PUT" and not taken:
            async with env.db.tenant("alpha") as conn:
                taken.append(
                    await conn.fetchval(
                        "UPDATE storage_items SET claimed_until = now() + interval '15 minutes'"
                        " WHERE path = 'assets/b.png' RETURNING claimed_until"
                    )
                )

    env.bucket.hook = take_over_b
    await mover.run_due(env.deps)
    assert [s.key for s in env.bucket.seen if s.method == "PUT"] == ["ev/screen/assets/a.png"]
    b = next(r for r in await items(env, "alpha") if r["path"] == "assets/b.png")
    assert (b["state"], b["claimed_until"]) == ("pending", taken[0])
