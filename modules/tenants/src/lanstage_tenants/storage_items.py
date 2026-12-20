"""The files offered to the event's bucket (plan #949 Task 4; contracts/tenants.md, Event
storage): a module writes a file to the platform volume as before, then offers it here; the mover
(mover.py) takes it to the bucket. Forget is the delete, read-url the read of a moved file.

A module acts only on its own files, as for the quota (`storage._check_owner`).
"""

from __future__ import annotations

import asyncio
import os
from datetime import timedelta
from typing import Any

from lanstage_kit import KitError
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import core, event_storage, model, mover, s3, storage, storage_guard
from .deps import deps
from .model import bad_request, body_of

MOVING_MODULES = ("screen", "tournament", "pizza")
"""Q2 A: what people upload, which is what grows. Theming's packages, screen's renders and the
like stay on the platform, so an unreachable bucket never unstyles a page or blanks a screen."""
READ_URL_SECONDS = 300


def check_path(value: object) -> str:
    """A path inside the module's tree, as the kit's `tenantFile` takes it."""
    if (
        not isinstance(value, str)
        or not 1 <= len(value) <= 512
        or value.startswith("/")
        or "\\" in value
        or "\0" in value
        or any(part in ("", ".", "..") for part in value.split("/"))
    ):
        raise bad_request("path: a relative path inside the module's files, no . or .. parts")
    return value


def _item(body: dict[str, Any], *, sized: bool) -> tuple[str, str, int]:
    allowed = {"module", "path", "bytes"} if sized else {"module", "path"}
    if set(body) - allowed:
        raise bad_request(f"only {', '.join(sorted(allowed))}")
    module = storage._module(body.get("module"))
    path = check_path(body.get("path"))
    size = model.check_storage_bytes(body.get("bytes"), "bytes") if sized else 0
    return module, path, size


async def offer(request: Request) -> Response:
    d, tid = deps(request), storage._tenant_query(request)
    module, path, size = _item(await body_of(request), sized=True)
    storage._check_owner(request, module)
    if module not in MOVING_MODULES:
        return JSONResponse({"moves": False})
    async with d.db.tenant(tid) as conn:
        current = await event_storage.current_row(conn)
        if current is None:
            return JSONResponse({"moves": False})
        # The same file offered again (the hourly re-offer, a retry) changes nothing: a new
        # generation would make a running upload lose for nothing.
        await conn.execute(
            "INSERT INTO storage_items (module, path, bytes, target_id, state)"
            " VALUES ($1, $2, $3, $4, 'pending')"
            " ON CONFLICT (tenant_id, module, path) DO UPDATE SET state = 'pending',"
            " generation = storage_items.generation + 1, bytes = EXCLUDED.bytes,"
            " target_id = EXCLUDED.target_id, attempts = 0, next_try_at = now(),"
            " claimed_until = NULL, last_error = NULL, failing_since = NULL, updated_at = now()"
            " WHERE NOT (storage_items.state IN ('pending', 'stored')"
            " AND storage_items.bytes = EXCLUDED.bytes)",
            module,
            path,
            size,
            current["id"],
        )
    return JSONResponse({"moves": True})


async def forget(request: Request) -> Response:
    """`local: true`: the file is on the platform (never offered, or still waiting), so the
    module deletes it. `local: false`: it is in the bucket; the mover deletes it there, retried
    until it goes. Either way the module releases the file's bytes as before: a file in the bucket
    left the count when it moved, so its bytes are counted again here first. Modules then never
    need to know where a file was (screen releases in its delete's transaction, before it calls
    this)."""
    d, tid = deps(request), storage._tenant_query(request)
    module, path, _ = _item(await body_of(request), sized=False)
    storage._check_owner(request, module)
    async with d.db.tenant(tid) as conn:
        row = await conn.fetchrow(
            "SELECT state, bytes FROM storage_items WHERE module = $1 AND path = $2 FOR UPDATE",
            module,
            path,
        )
        if row is None:
            return JSONResponse({"local": True})
        if row["state"] == "pending":
            # A running upload's finish matches no row, so it deletes what it wrote.
            await conn.execute(
                "DELETE FROM storage_items WHERE module = $1 AND path = $2", module, path
            )
            return JSONResponse({"local": True})
        if row["state"] == "stored":
            # Less what the module's release could not take, when it came first (storage.release).
            await conn.execute(
                "INSERT INTO storage_counts (module, bytes) VALUES ($1, $2) ON CONFLICT"
                " (tenant_id, module) DO UPDATE SET bytes = storage_counts.bytes"
                " + GREATEST(EXCLUDED.bytes - storage_counts.released_early, 0),"
                " released_early = GREATEST(storage_counts.released_early - EXCLUDED.bytes, 0)",
                module,
                row["bytes"],
            )
        await conn.execute(
            "UPDATE storage_items SET state = 'deleting', generation = generation + 1,"
            " attempts = 0, next_try_at = now(), claimed_until = NULL, updated_at = now()"
            " WHERE module = $1 AND path = $2",
            module,
            path,
        )
    # A row already deleting may be an upload that lost to a switch back to the platform: its
    # bucket copy goes, but the file is still here too, and only the module can delete it (#1343).
    local = mover.local_path(d, tid, module, path)
    here = row["state"] == "deleting" and await asyncio.to_thread(os.path.exists, local)
    return JSONResponse({"local": here})


async def read_url(request: Request) -> Response:
    """A presigned GET for a moved file, and the address the guard checked, which the module
    connects to (no second lookup: Review Focus 6). The URL opens the object for 300 s; the
    module keeps it in memory and never hands it to a client."""
    d, tid = deps(request), storage._tenant_query(request)
    module, path, _ = _item(await body_of(request), sized=False)
    storage._check_owner(request, module)
    async with d.db.tenant(tid) as conn:
        row = await conn.fetchrow(
            "SELECT target_id FROM storage_items WHERE module = $1 AND path = $2"
            " AND state = 'stored'",
            module,
            path,
        )
        if row is None:
            raise KitError("this file is not in the event's bucket", status=404, code="not_stored")
        target, set_by = await event_storage.target_by_id(d, conn, tid, row["target_id"])
        refused = await event_storage.refused_hosts(conn, d)
    try:
        address = await storage_guard.check(
            target, set_by=set_by, resolve=d.buckets.resolve, refused_hosts=refused
        )
    except s3.S3Error as e:
        raise KitError(
            f"the event's bucket cannot be reached ({e.code})",
            status=503,
            code="storage_unavailable",
        ) from e
    now = core.now()
    key = s3.object_key(target, module, path)
    return JSONResponse(
        {
            "url": s3.presign_get(target, key, now, READ_URL_SECONDS),
            "address": address,
            "expires_at": model.iso(now + timedelta(seconds=READ_URL_SECONDS)),
        }
    )


INTERNAL_ROUTES = [
    Route("/internal/tenants/storage/offer", offer, methods=["POST"]),
    Route("/internal/tenants/storage/forget", forget, methods=["POST"]),
    Route("/internal/tenants/storage/read-url", read_url, methods=["POST"]),
]
