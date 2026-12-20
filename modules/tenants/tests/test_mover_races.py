"""The mover against calls that land during an upload (#1343, follow-ups of #949): a setting that
keeps the bucket's place, a switch back to the platform, and a release before the forget."""

from __future__ import annotations

from conftest import Env, make_tenant
from storage_helpers import call, give_bucket, items
from test_mover import DATA, HOST, PATH, TARGET_PATH, _count, _local, _write_and_offer

from lanstage_tenants import mover

KEY = f"ev/screen/{PATH}"


def _same_place(version: int) -> dict[str, object]:
    """The bucket give_bucket made, with a new secret: a key rotation, the same place."""
    return {
        "kind": "s3",
        "endpoint": "https://bucket.example.test",
        "region": "eu-north-1",
        "bucket": "events",
        "prefix": "ev/",
        "access_key_id": "AKID",
        "secret": "a-rotated-secret",
        "version": version,
    }


async def _save(env: Env, body: dict[str, object]) -> None:
    async with env.client(HOST) as c:
        r = await c.put(TARGET_PATH, json=body, headers=env.rights.sign_in("u_admin"))
        assert r.status_code == 200, r.text


async def _admin_event(env: Env) -> int:
    await make_tenant(env.db, "alpha", HOST, admins=("u_admin",))
    return await give_bucket(env, "alpha", prefix="ev/")


async def test_a_rotated_secret_lets_an_upload_under_way_finish(env: Env) -> None:
    target = await _admin_event(env)
    await _write_and_offer(env)
    saved: list[int] = []

    async def rotate_during_put(method: str) -> None:
        if method == "PUT" and not saved:
            saved.append(0)
            await _save(env, _same_place(target))

    env.bucket.hook = rotate_during_put
    await mover.run_due(env.deps)
    env.bucket.hook = None
    # The same place: the copy just written is the one the new setting wants, so it stays.
    assert env.bucket.objects == {KEY: DATA}
    [row] = await items(env, "alpha")
    assert row["state"] == "stored" and not _local(env).exists()
    # The save's own connection test deletes its probe; nothing deletes the file's key.
    assert KEY not in [s.key for s in env.bucket.seen if s.method == "DELETE"]


async def test_a_rotated_secret_retries_a_file_backing_off_at_once(env: Env) -> None:
    target = await _admin_event(env)
    await _write_and_offer(env)
    # The old key was revoked: the file waits out its backoff with the bucket's refusal.
    async with env.db.tenant("alpha") as conn:
        await conn.execute(
            "UPDATE storage_items SET attempts = 5, next_try_at = now() + interval '1 hour',"
            " last_error = 'denied', failing_since = now() - interval '1 hour'"
        )
    [before] = await items(env, "alpha")
    await _save(env, _same_place(target))
    [row] = await items(env, "alpha")
    assert row["state"] == "pending" and row["target_id"] != target
    assert row["attempts"] == 0 and row["last_error"] is None and row["failing_since"] is None
    async with env.db.tenant("alpha") as conn:
        assert await conn.fetchval("SELECT next_try_at <= now() FROM storage_items")
    # Still the same place, so an upload under way keeps its generation and finishes.
    assert row["generation"] == before["generation"]
    await mover.run_due(env.deps)
    assert env.bucket.objects == {KEY: DATA}
    [row] = await items(env, "alpha")
    assert row["state"] == "stored"


async def test_a_lost_upload_never_deletes_a_copy_stored_at_the_same_place(env: Env) -> None:
    target = await _admin_event(env)
    await _write_and_offer(env)
    nested: list[int] = []

    async def meanwhile(method: str) -> None:
        if method != "PUT" or nested:
            return
        nested.append(0)
        await _save(env, _same_place(target))
        # The module offers the file again, so this upload loses, and another container takes
        # the new offer to the same key in the bucket before this one finishes.
        r = await call(
            env, "screen", "offer", "alpha", {"module": "screen", "path": PATH, "bytes": 1}
        )
        assert r.json() == {"moves": True}
        await mover.run_due(env.deps)
        assert env.bucket.objects == {KEY: DATA}

    env.bucket.hook = meanwhile
    await mover.run_due(env.deps)
    env.bucket.hook = None
    assert env.bucket.objects == {KEY: DATA}
    [row] = await items(env, "alpha")
    assert row["state"] == "stored"


async def test_after_a_switch_back_during_an_upload_forget_lets_the_module_delete_its_file(
    env: Env,
) -> None:
    target = await _admin_event(env)
    await _write_and_offer(env)
    switched: list[int] = []

    async def switch_during_put(method: str) -> None:
        if method == "PUT" and not switched:
            switched.append(0)
            await _save(env, {"kind": "platform", "version": target})

    env.bucket.hook = switch_during_put
    await mover.run_due(env.deps)
    env.bucket.hook = None
    assert _local(env).exists()
    # The file is still here: forget must say so, or the module never unlinks it.
    r = await call(env, "screen", "forget", "alpha", {"module": "screen", "path": PATH})
    assert r.json() == {"local": True}
    await mover.run_due(env.deps)
    assert env.bucket.objects == {} and await items(env, "alpha") == []


async def test_an_upload_that_finishes_between_release_and_forget_leaves_the_count_right(
    env: Env,
) -> None:
    await _admin_event(env)
    await _write_and_offer(env)
    released: list[int] = []

    async def release_during_put(method: str) -> None:
        if method == "PUT" and not released:
            released.append(0)
            # Screen's order: the release in its delete's transaction, then the forget.
            r = await call(
                env, "screen", "release", "alpha", {"module": "screen", "bytes": len(DATA)}
            )
            assert r.status_code == 200, r.text

    env.bucket.hook = release_during_put
    await mover.run_due(env.deps)
    env.bucket.hook = None
    assert await _count(env) == 0
    r = await call(env, "screen", "forget", "alpha", {"module": "screen", "path": PATH})
    assert r.json() == {"local": False}
    assert await _count(env) == 0
