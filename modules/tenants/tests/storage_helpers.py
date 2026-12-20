"""Shared by the offer, read and mover tests (#949): an event with a bucket, set straight in the
table (the setting's own tests are in test_event_storage.py)."""

from __future__ import annotations

from typing import Any

from conftest import Env

from lanstage_tenants import event_storage

SECRET = "bucket-secret"


async def give_bucket(
    env: Env,
    tid: str,
    *,
    endpoint: str = "https://bucket.example.test",
    set_by: str = "event",
    prefix: str = "",
) -> int:
    """Makes a new current target for the event (retiring the old one) and answers its id."""
    async with env.db.tenant(tid) as conn:
        await conn.execute("UPDATE storage_targets SET retired_at = now() WHERE retired_at IS NULL")
        target_id: int = await conn.fetchval("SELECT nextval('storage_targets_id_seq')")
        await conn.execute(
            "INSERT INTO storage_targets (id, endpoint, region, bucket, prefix, path_style,"
            " access_key_id, secret_sealed, set_by, tested_at)"
            " VALUES ($1, $2, 'eu-north-1', 'events', $3, true, 'AKID', $4, $5, now())",
            target_id,
            endpoint,
            prefix,
            env.deps.buckets.box.seal(SECRET, event_storage.aad(tid, target_id)),
            set_by,
        )
    return target_id


async def items(env: Env, tid: str) -> list[dict[str, Any]]:
    async with env.db.tenant(tid) as conn:
        rows = await conn.fetch("SELECT * FROM storage_items ORDER BY module, path")
    return [dict(r) for r in rows]


async def call(env: Env, module: str, what: str, tid: str, body: dict[str, Any]) -> Any:
    async with env.module(module) as c:
        return await c.post(
            f"/internal/tenants/storage/{what}", params={"tenant_id": tid}, json=body
        )
