"""Offer, forget and read-url (plan #949 Task 4), and the usage's `remote` part."""

from __future__ import annotations

from datetime import UTC, datetime
from urllib.parse import parse_qs, urlsplit

from conftest import Env, make_tenant
from storage_helpers import SECRET, call, give_bucket, items

from lanstage_tenants import s3

HOST = "alpha.example.org"
FILE = {"module": "screen", "path": "assets/ab/cd.png", "bytes": 120}


async def _event(env: Env, *, bucket: bool = True) -> int:
    await make_tenant(env.db, "alpha", HOST, admins=("u_admin",))
    return await give_bucket(env, "alpha") if bucket else 0


async def test_offer_on_platform_event_does_not_move(env: Env) -> None:
    await _event(env, bucket=False)
    r = await call(env, "screen", "offer", "alpha", FILE)
    assert r.json() == {"moves": False}
    assert await items(env, "alpha") == []


async def test_offer_from_non_moving_module_does_not_move(env: Env) -> None:
    await _event(env)
    r = await call(env, "theming", "offer", "alpha", FILE | {"module": "theming"})
    assert r.json() == {"moves": False}
    assert await items(env, "alpha") == []


async def test_offer_records_pending(env: Env) -> None:
    target = await _event(env)
    r = await call(env, "screen", "offer", "alpha", FILE)
    assert r.json() == {"moves": True}
    [row] = await items(env, "alpha")
    assert (row["state"], row["bytes"], row["target_id"], row["generation"]) == (
        "pending",
        120,
        target,
        1,
    )


async def test_reoffer_of_stored_same_size_is_noop(env: Env) -> None:
    await _event(env)
    await call(env, "screen", "offer", "alpha", FILE)
    async with env.db.tenant("alpha") as conn:
        await conn.execute("UPDATE storage_items SET state = 'stored'")
    await call(env, "screen", "offer", "alpha", FILE)
    await call(env, "screen", "offer", "alpha", FILE)
    [row] = await items(env, "alpha")
    assert (row["state"], row["generation"]) == ("stored", 1)
    await call(env, "screen", "offer", "alpha", FILE | {"bytes": 121})
    [row] = await items(env, "alpha")
    assert (row["state"], row["generation"], row["bytes"]) == ("pending", 2, 121)


async def test_offer_other_module_forbidden(env: Env) -> None:
    await _event(env)
    for what in ("offer", "forget", "read-url"):
        body = FILE if what == "offer" else {"module": "screen", "path": FILE["path"]}
        r = await call(env, "tournament", what, "alpha", body)
        assert (r.status_code, r.json()["error"]["code"]) == (403, "service_forbidden")


async def test_bad_paths_refused(env: Env) -> None:
    await _event(env)
    for path in ("../x", "/abs", "a//b", "a/./b", ""):
        r = await call(env, "screen", "offer", "alpha", FILE | {"path": path})
        assert r.status_code == 400, path


async def test_forget_pending_is_local(env: Env) -> None:
    await _event(env)
    await call(env, "screen", "offer", "alpha", FILE)
    r = await call(env, "screen", "forget", "alpha", {"module": "screen", "path": FILE["path"]})
    assert r.json() == {"local": True}
    assert await items(env, "alpha") == []
    never = await call(env, "screen", "forget", "alpha", {"module": "screen", "path": "x.png"})
    assert never.json() == {"local": True}


async def test_forget_stored_turns_deleting(env: Env) -> None:
    await _event(env)
    await call(env, "screen", "offer", "alpha", FILE)
    async with env.db.tenant("alpha") as conn:
        await conn.execute("UPDATE storage_items SET state = 'stored'")
    r = await call(env, "screen", "forget", "alpha", {"module": "screen", "path": FILE["path"]})
    assert r.json() == {"local": False}
    [row] = await items(env, "alpha")
    assert (row["state"], row["generation"]) == ("deleting", 2)
    # Counted again, so the module's release, as for a local file, balances.
    async with env.db.tenant("alpha") as conn:
        assert (
            await conn.fetchval("SELECT bytes FROM storage_counts WHERE module = 'screen'") == 120
        )
    again = await call(env, "screen", "forget", "alpha", {"module": "screen", "path": FILE["path"]})
    assert again.json() == {"local": False}
    async with env.db.tenant("alpha") as conn:
        assert (
            await conn.fetchval("SELECT bytes FROM storage_counts WHERE module = 'screen'") == 120
        )


async def test_repair_leaves_out_moved_files(env: Env) -> None:
    await _event(env)
    await call(env, "screen", "offer", "alpha", FILE)
    await call(env, "screen", "offer", "alpha", FILE | {"path": "b.png", "bytes": 30})
    async with env.db.tenant("alpha") as conn:
        await conn.execute("UPDATE storage_items SET state = 'stored' WHERE path = 'b.png'")
    async with env.module("screen") as c:
        r = await c.put(
            "/internal/tenants/storage/modules/screen",
            params={"tenant_id": "alpha"},
            json={"bytes": 150},
        )
    assert r.json()["modules"] == {"screen": 120}


async def test_read_url_for_stored_row(env: Env) -> None:
    target_id = await _event(env)
    await call(env, "screen", "offer", "alpha", FILE)
    async with env.db.tenant("alpha") as conn:
        await conn.execute("UPDATE storage_items SET state = 'stored'")
    r = await call(env, "screen", "read-url", "alpha", {"module": "screen", "path": FILE["path"]})
    assert r.status_code == 200, r.text
    got = r.json()
    assert got["address"] == "1.1.1.1"
    url = urlsplit(got["url"])
    assert url.netloc == "bucket.example.test"
    assert url.path == "/events/screen/assets/ab/cd.png"
    query = parse_qs(url.query)
    assert query["X-Amz-Expires"] == ["300"]
    signed_at = datetime.strptime(query["X-Amz-Date"][0], "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC)
    target = s3.Target(
        "https://bucket.example.test", "eu-north-1", "events", "", True, "AKID", SECRET
    )
    assert got["url"] == s3.presign_get(target, "screen/assets/ab/cd.png", signed_at)
    assert target_id > 0


async def test_read_url_not_stored_404(env: Env) -> None:
    await _event(env)
    await call(env, "screen", "offer", "alpha", FILE)
    r = await call(env, "screen", "read-url", "alpha", {"module": "screen", "path": FILE["path"]})
    assert (r.status_code, r.json()["error"]["code"]) == (404, "not_stored")


async def test_read_url_blocked_address_is_503(env: Env) -> None:
    await _event(env)
    await call(env, "screen", "offer", "alpha", FILE)
    async with env.db.tenant("alpha") as conn:
        await conn.execute("UPDATE storage_items SET state = 'stored'")
    env.addresses["bucket.example.test"] = ["10.0.0.5"]
    r = await call(env, "screen", "read-url", "alpha", {"module": "screen", "path": FILE["path"]})
    assert (r.status_code, r.json()["error"]["code"]) == (503, "storage_unavailable")


async def test_usage_shows_remote_backlog(env: Env) -> None:
    await _event(env)
    admin = env.rights.sign_in("u_admin")
    async with env.client(HOST) as c:
        before = (await c.get("/api/tenants/current/storage", headers=admin)).json()
    assert before["remote"] == {
        "bucket": "events",
        "pending_items": 0,
        "pending_bytes": 0,
        "failing_since": None,
        "last_error": None,
    }
    await call(env, "screen", "offer", "alpha", FILE)
    await call(env, "screen", "offer", "alpha", FILE | {"path": "b.png", "bytes": 5})
    async with env.db.tenant("alpha") as conn:
        await conn.execute(
            "UPDATE storage_items SET attempts = 2, last_error = 'unreachable',"
            " failing_since = '2026-12-08T14:05:00Z' WHERE path = 'b.png'"
        )
    async with env.client(HOST) as c:
        after = (await c.get("/api/tenants/current/storage", headers=admin)).json()
    assert after["remote"] == {
        "bucket": "events",
        "pending_items": 2,
        "pending_bytes": 125,
        "failing_since": "2026-12-08T14:05:00Z",
        "last_error": "unreachable",
    }


async def test_rows_isolated_by_tenant(env: Env) -> None:
    await _event(env)
    await make_tenant(env.db, "beta", "beta.example.org")
    await give_bucket(env, "beta")
    await call(env, "screen", "offer", "alpha", FILE)
    assert await items(env, "beta") == []
    r = await call(env, "screen", "forget", "beta", {"module": "screen", "path": FILE["path"]})
    assert r.json() == {"local": True}
    assert len(await items(env, "alpha")) == 1
    r = await call(env, "screen", "read-url", "beta", {"module": "screen", "path": FILE["path"]})
    assert r.status_code == 404


async def _screen_count(env: Env) -> int:
    async with env.db.tenant("alpha") as conn:
        value: int = await conn.fetchval("SELECT bytes FROM storage_counts WHERE module = 'screen'")
    return value


async def test_release_before_forget_of_a_moved_file_balances(env: Env) -> None:
    # Screen releases in its delete's transaction, before it calls forget: the release finds the
    # moved file's bytes already out of the count and stops at 0, so forget must not add them all.
    await _event(env)
    await call(env, "screen", "offer", "alpha", FILE)
    async with env.db.tenant("alpha") as conn:
        await conn.execute("UPDATE storage_items SET state = 'stored'")
        await conn.execute("INSERT INTO storage_counts (module, bytes) VALUES ('screen', 30)")
    async with env.module("screen") as c:
        r = await c.post(
            "/internal/tenants/storage/release",
            params={"tenant_id": "alpha"},
            json={"module": "screen", "bytes": 120},
        )
        assert r.status_code == 200, r.text
    assert await _screen_count(env) == 0
    await call(env, "screen", "forget", "alpha", {"module": "screen", "path": FILE["path"]})
    assert await _screen_count(env) == 30


async def test_release_past_zero_without_moved_files_keeps_nothing_back(env: Env) -> None:
    await _event(env)
    async with env.db.tenant("alpha") as conn:
        await conn.execute("INSERT INTO storage_counts (module, bytes) VALUES ('screen', 30)")
    async with env.module("screen") as c:
        await c.post(
            "/internal/tenants/storage/release",
            params={"tenant_id": "alpha"},
            json={"module": "screen", "bytes": 100},
        )
    await call(env, "screen", "offer", "alpha", FILE)
    async with env.db.tenant("alpha") as conn:
        await conn.execute("UPDATE storage_items SET state = 'stored'")
    await call(env, "screen", "forget", "alpha", {"module": "screen", "path": FILE["path"]})
    assert await _screen_count(env) == 120  # the module's own release of it follows
