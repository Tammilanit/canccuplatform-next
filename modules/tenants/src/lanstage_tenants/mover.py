"""The mover (plan #949 Task 5): takes offered files to the event's bucket and deletes forgotten
ones there, in the 30 s timers loop of every container.

A file leaves the platform only once the bucket holds a checked copy: the PUT's ETag equals the
MD5 computed while streaming, and a HEAD shows the same size. Only then is the local file deleted
and its bytes released from the quota. Any failure leaves the file where it is and retries with
backoff (60 s doubling, at most 1 h), for ever: nothing is lost while a bucket is away.

Rows are claimed with a conditional UPDATE (`claimed_until`), so two containers never work on one
row; `generation` makes the module's last call win over an upload already under way.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import os
from collections.abc import AsyncIterator
from datetime import datetime
from typing import Any

from lanstage_kit import tenant_file, tenant_scope

from . import core, event_storage, s3, storage_guard
from .deps import Deps

log = logging.getLogger("lanstage.tenants.mover")
CHUNK = 1024 * 1024
CLAIM = "15 minutes"
UPLOAD_SECONDS = 600


def local_path(d: Deps, tid: str, module: str, path: str) -> str:
    with tenant_scope(tid):
        return tenant_file(module, path, d.files.root)


async def run_due(d: Deps, *, batch: int = 8) -> None:
    async with d.db.platform() as conn:
        tenants = [r["id"] for r in await conn.fetch("SELECT id FROM tenants ORDER BY id")]
    for tid in tenants:
        async with d.db.tenant(tid) as conn:
            rows = await conn.fetch(
                "UPDATE storage_items SET claimed_until = now() + interval '" + CLAIM + "'"
                " WHERE (module, path) IN (SELECT module, path FROM storage_items"
                " WHERE state IN ('pending', 'deleting') AND next_try_at <= now()"
                " AND (claimed_until IS NULL OR claimed_until < now())"
                " ORDER BY next_try_at LIMIT $1 FOR UPDATE SKIP LOCKED)"
                " RETURNING module, path, bytes, generation, target_id, state, claimed_until",
                batch,
            )
        held = {(r["module"], r["path"]): r["claimed_until"] for r in rows}
        for i, row in enumerate(rows):
            if not await _renew(d, tid, rows[i:], held):
                continue  # the claim lapsed, and another container may hold the row now
            try:
                if row["state"] == "pending":
                    await _upload(d, tid, row)
                else:
                    await _delete(d, tid, row)
            except s3.S3Error as e:
                await _failed(d, tid, row, e.code)
            except Exception:  # one bad row never stops the others; it is retried
                log.exception("moving a file failed", extra={"tenant": tid})
                await _failed(d, tid, row, "failed")


async def _renew(d: Deps, tid: str, rows: list[Any], held: dict[tuple[str, str], datetime]) -> bool:
    """Extends the claim of this batch's unfinished rows before each row, so the claim never
    lapses under a batch that takes longer than it (8 uploads of up to UPLOAD_SECONDS each).
    False when the first row's claim already lapsed: it is left to whoever claimed it since.
    `held` is the `claimed_until` this container last set on each row, which is how a claim is
    told apart from another container's that came after a lapse (now() differs per transaction)."""
    mine = [r for r in rows if (r["module"], r["path"]) in held]
    async with d.db.tenant(tid) as conn:
        kept = await conn.fetch(
            "UPDATE storage_items s SET claimed_until = now() + interval '" + CLAIM + "'"
            " FROM unnest($1::text[], $2::text[], $3::bigint[], $4::timestamptz[])"
            " AS u(module, path, generation, held)"
            " WHERE s.module = u.module AND s.path = u.path AND s.generation = u.generation"
            " AND s.claimed_until = u.held AND s.claimed_until > now()"
            " RETURNING s.module, s.path, s.claimed_until",
            [r["module"] for r in mine],
            [r["path"] for r in mine],
            [r["generation"] for r in mine],
            [held[(r["module"], r["path"])] for r in mine],
        )
    lost = {(r["module"], r["path"]) for r in mine}
    for k in kept:
        held[(k["module"], k["path"])] = k["claimed_until"]
        lost.discard((k["module"], k["path"]))
    for key in lost:
        del held[key]
    return (rows[0]["module"], rows[0]["path"]) in held


async def _target(d: Deps, tid: str, target_id: int) -> tuple[s3.Target, str]:
    """The row's own target (a retired one too, Q3 A) and the address the guard allows now."""
    async with d.db.tenant(tid) as conn:
        target, set_by = await event_storage.target_by_id(d, conn, tid, target_id)
        refused = await event_storage.refused_hosts(conn, d)
    address = await storage_guard.check(
        target, set_by=set_by, resolve=d.buckets.resolve, refused_hosts=refused
    )
    return target, address


async def _stream(path: str, md5: Any) -> AsyncIterator[bytes]:
    with open(path, "rb") as f:  # noqa: ASYNC230 -- each read runs in a thread
        while chunk := await asyncio.to_thread(f.read, CHUNK):
            md5.update(chunk)
            yield chunk


async def _upload(d: Deps, tid: str, row: Any) -> None:
    module, path = row["module"], row["path"]
    local = local_path(d, tid, module, path)
    try:
        size = os.stat(local).st_size
    except FileNotFoundError:
        # Nothing left to move: the module deleted it without telling us. The module's own
        # repair recount stays right, as the bytes were never released here.
        async with d.db.tenant(tid) as conn:
            await conn.execute(
                "DELETE FROM storage_items WHERE module = $1 AND path = $2 AND generation = $3"
                " AND state = 'pending'",  # another container may have stored it meanwhile
                module,
                path,
                row["generation"],
            )
        return
    target, address = await _target(d, tid, row["target_id"])
    key = s3.object_key(target, module, path)
    md5 = hashlib.md5(usedforsecurity=False)
    etag = await s3.put(
        d.buckets.http,
        target,
        key,
        _stream(local, md5),
        size,
        core.now(),
        address=address,
        wait=UPLOAD_SECONDS,
    )
    if etag.lower() != md5.hexdigest():
        raise s3.S3Error("integrity")
    if await s3.head(d.buckets.http, target, key, core.now(), address=address) != size:
        raise s3.S3Error("integrity")
    async with d.db.tenant(tid) as conn:
        done = await conn.fetchval(
            "UPDATE storage_items SET state = 'stored', claimed_until = NULL, attempts = 0,"
            " last_error = NULL, failing_since = NULL, updated_at = now()"
            " WHERE module = $1 AND path = $2 AND generation = $3 AND state = 'pending'"
            " RETURNING bytes",
            module,
            path,
            row["generation"],
        )
        if done is None:
            # The module deleted or replaced the file during the upload, or the event's storage
            # changed: that call wins. The object just written goes, unless a new offer will
            # write the key in this bucket again anyway.
            await conn.execute(
                "INSERT INTO storage_items (module, path, bytes, target_id, state)"
                " VALUES ($1, $2, 0, $3, 'deleting') ON CONFLICT DO NOTHING",
                module,
                path,
                row["target_id"],
            )
            # Only a row for another place: one whose target writes this very key (a rotated
            # secret) may hold a copy another container has just stored there (#1343).
            elsewhere = await conn.fetchval(
                "SELECT 1 FROM storage_items i JOIN storage_targets n ON n.id = i.target_id"
                " JOIN storage_targets o ON o.id = $3"
                " WHERE i.module = $1 AND i.path = $2 AND i.target_id <> $3"
                " AND (n.endpoint, n.bucket, n.prefix) IS DISTINCT FROM"
                " (o.endpoint, o.bucket, o.prefix)",
                module,
                path,
                row["target_id"],
            )
        else:
            # What the count cannot take was released before this finished (screen releases,
            # then forgets): kept as released_early, as storage.release keeps it, so the forget
            # that counts the file again balances (#1343).
            await conn.execute(
                "UPDATE storage_counts SET bytes = GREATEST(bytes - $2, 0),"
                " released_early = LEAST(released_early + GREATEST($2 - bytes, 0),"
                " (SELECT coalesce(sum(i.bytes), 0)::bigint FROM storage_items i"
                " WHERE i.module = $1 AND i.state = 'stored'))"
                " WHERE module = $1",
                module,
                done,
            )
    if done is None:
        if elsewhere:  # its row waits for the new bucket now: none is left to delete this copy
            await s3.delete(d.buckets.http, target, key, core.now(), address=address)
        return
    # After the commit: a reader that finds the file gone asks for the bucket copy instead.
    try:
        os.unlink(local)
    except FileNotFoundError:
        pass


async def _delete(d: Deps, tid: str, row: Any) -> None:
    target, address = await _target(d, tid, row["target_id"])
    key = s3.object_key(target, row["module"], row["path"])
    async with d.db.tenant(tid) as conn:
        # Locked and re-read first: a new offer of the same path (screen's names are content
        # hashes) may have made the row pending again, and its object must not be deleted. The
        # lock also holds that offer back until the delete is done.
        still = await conn.fetchval(
            "SELECT 1 FROM storage_items WHERE module = $1 AND path = $2 AND generation = $3"
            " AND state = 'deleting' FOR UPDATE",
            row["module"],
            row["path"],
            row["generation"],
        )
        if still is None:
            return
        await s3.delete(d.buckets.http, target, key, core.now(), address=address)
        await conn.execute(
            "DELETE FROM storage_items WHERE module = $1 AND path = $2 AND generation = $3"
            " AND state = 'deleting'",
            row["module"],
            row["path"],
            row["generation"],
        )


async def _failed(d: Deps, tid: str, row: Any, code: str) -> None:
    async with d.db.tenant(tid) as conn:
        await conn.execute(
            "UPDATE storage_items SET attempts = attempts + 1,"
            " next_try_at = now() + least(60 * power(2, attempts), 3600) * interval '1 second',"
            " last_error = $4, failing_since = coalesce(failing_since, now()),"
            " claimed_until = NULL, updated_at = now()"
            " WHERE module = $1 AND path = $2 AND generation = $3",
            row["module"],
            row["path"],
            row["generation"],
            code,
        )
