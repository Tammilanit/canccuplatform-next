"""The superadmins (contracts/tenants.md, Superadmin; #1301): the superadmins paths, and the
record admin keeps here when someone signs in on the superadmin hostname.

Users live in admin until #150, so this module's `users` table holds superadmins, present and
removed (and rows refused sign-ins left before #1589): those the shell made (`seed.add_superadmin`,
by Discord id, before they have a platform user id) and those `PUT` added; and, unflagged, the
first admins a new event named (`registry.create_tenant`, #1616). A refused sign-in writes
nothing (#1589). A sign-in adopts the platform user id for a row added by Discord id, so every path
and audit entry after it names the user as admin's sessions do."""

from __future__ import annotations

import logging
import secrets
from typing import Any

import asyncpg
import httpx
from lanstage_kit import KitError, ServiceForbidden
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import audit
from .deps import deps
from .model import bad_request, body_of, conflict, not_found
from .users import DISCORD_ID, USER_ID

log = logging.getLogger("lanstage.tenants")

NAME_MOST = 100
SIGN_IN_CALLER = "admin"
"""The one module that signs people in: no other module's word may change a superadmin's row."""
NOT_RECORDED = {"superadmin": False, "mfa_enabled": False}


def _admin_only(request: Request) -> None:
    if request.state.service != SIGN_IN_CALLER:
        raise ServiceForbidden("only admin's sign-in records superadmins' sign-ins")


def _user_id(request: Request) -> str:
    user_id: str = request.path_params["user_id"]
    if USER_ID.fullmatch(user_id) is None:
        raise not_found()
    return user_id


def _flags(row: Any) -> dict[str, bool]:
    return {"superadmin": bool(row["superadmin"]), "mfa_enabled": bool(row["mfa_enabled"])}


async def record_sign_in(request: Request) -> Response:
    """`POST /internal/tenants/superadmins/sign-in`: admin verified someone with Discord on the
    superadmin hostname; for a superadmin, keep their row and answer their flag and two-factor.
    Anyone else on the tailnet may try, so a Discord id whose row is no superadmin's (or that
    has none) is refused with nothing written (#1589)."""
    _admin_only(request)
    body = await body_of(request)
    user_id, discord_id = body.get("user_id"), body.get("discord_user_id")
    name, mfa = body.get("name"), body.get("mfa_enabled")
    if not isinstance(user_id, str) or USER_ID.fullmatch(user_id) is None:
        raise bad_request("user_id: a platform user id")
    if not isinstance(discord_id, str) or DISCORD_ID.fullmatch(discord_id) is None:
        raise bad_request("discord_user_id: a Discord id")
    if not isinstance(name, str) or not name.strip() or len(name) > NAME_MOST:
        raise bad_request(f"name: 1 to {NAME_MOST} characters")
    if not isinstance(mfa, bool):
        raise bad_request("mfa_enabled: true or false")
    async with deps(request).db.platform() as conn:
        found = await conn.fetchrow(
            "SELECT id, superadmin FROM users WHERE discord_id = $1 FOR UPDATE", discord_id
        )
        if found is None or not found["superadmin"]:
            return JSONResponse(NOT_RECORDED)
        if found["id"] != user_id:
            try:
                async with conn.transaction():  # a savepoint: a refusal keeps the shell's row
                    await conn.execute(
                        "UPDATE users SET id = $1 WHERE discord_id = $2", user_id, discord_id
                    )
            except (asyncpg.UniqueViolationError, asyncpg.ForeignKeyViolationError) as exc:
                # The id is another row's, or an event names the shell's id as its admin: the
                # row stays as it is, and this sign-in is no superadmin's (fails closed).
                log.warning("superadmin row for %s kept its id: %s", user_id, type(exc).__name__)
                return JSONResponse(NOT_RECORDED)
        row = await conn.fetchrow(
            "UPDATE users SET name = $3, mfa_enabled = $4 WHERE id = $1 AND discord_id = $2"
            " RETURNING superadmin, mfa_enabled",
            user_id,
            discord_id,
            name.strip(),
            mfa,
        )
    if row is None:  # the platform user id is another Discord account's row
        log.warning("superadmin row %s belongs to another Discord account", user_id)
        return JSONResponse(NOT_RECORDED)
    return JSONResponse(_flags(row))


async def read_flags(request: Request) -> Response:
    """`GET /internal/tenants/superadmins/{user_id}`: admin reads it for each platform session, so
    a superadmin removed here stops being one at once (as far as the kit's 30 s cache allows)."""
    _admin_only(request)
    user_id = request.path_params["user_id"]
    async with deps(request).db.platform() as conn:
        row = await conn.fetchrow(
            "SELECT superadmin, mfa_enabled FROM users WHERE id = $1", user_id
        )
    return JSONResponse(NOT_RECORDED if row is None else _flags(row))


async def list_superadmins(request: Request) -> Response:
    d = deps(request)
    await d.caller.superadmin(request)
    async with d.db.platform() as conn:
        rows = await conn.fetch(
            "SELECT id, name FROM users WHERE superadmin ORDER BY lower(name), id"
        )
    return JSONResponse({"superadmins": [{"id": r["id"], "name": r["name"]} for r in rows]})


async def add_superadmin(request: Request) -> Response:
    d = deps(request)
    session = await d.caller.superadmin(request)
    user_id = _user_id(request)
    async with d.db.platform() as conn:
        row = await conn.fetchrow(
            "SELECT name, superadmin, mfa_enabled FROM users WHERE id = $1 FOR UPDATE", user_id
        )
        flagged: str | None = user_id  # the row flagged now, for the audit
        if row is None:
            # Someone admin knows (signed in to an event) gets a row by their Discord id, as the
            # shell's does: two-factor unknown, so no superadmin path or session opens to them
            # until they sign in here with it on (#1589).
            try:
                known = await d.users.get(user_id)
            except httpx.HTTPError as exc:
                raise KitError("users are unavailable", status=503, code="unavailable") from exc
            if known is None:
                raise not_found()
            # A row of their Discord id under another id (the shell's) is theirs: it is the one
            # flagged, and their sign-in here gives it this id.
            flagged = await conn.fetchval(
                "INSERT INTO users (id, discord_id, name, superadmin, audit_ref)"
                " VALUES ($1, $2, $3, true, $4)"
                " ON CONFLICT (discord_id) DO UPDATE SET superadmin = true RETURNING id",
                user_id,
                known.discord_user_id,
                known.name,
                "aud_" + secrets.token_hex(12),
            )
            name = known.name
        else:
            name = row["name"]
            if row["superadmin"]:
                flagged = None
            else:
                await conn.execute("UPDATE users SET superadmin = true WHERE id = $1", user_id)
        if flagged is not None:
            actor = await audit.user_actor(conn, session.user_id)
            await audit.append(
                conn, None, actor, "tenants.superadmin.added", {"type": "user", "id": flagged}
            )
    return JSONResponse({"id": user_id, "name": name})


async def remove_superadmin(request: Request) -> Response:
    d = deps(request)
    session = await d.caller.superadmin(request)
    user_id = _user_id(request)
    async with d.db.platform() as conn:
        # Every superadmin row locked: two removals at once cannot both pass the last-one check.
        locked = await conn.fetch("SELECT id, mfa_enabled FROM users WHERE superadmin FOR UPDATE")
        if user_id not in {r["id"] for r in locked}:
            raise not_found()
        # Only one who can sign in counts: a row without two-factor (the shell's, before its
        # person signs in here) opens no superadmin path.
        if not any(r["mfa_enabled"] for r in locked if r["id"] != user_id):
            raise conflict("last_superadmin", "the platform keeps at least one superadmin")
        actor = await audit.user_actor(conn, session.user_id)
        await conn.execute("UPDATE users SET superadmin = false WHERE id = $1", user_id)
        await audit.append(
            conn, None, actor, "tenants.superadmin.removed", {"type": "user", "id": user_id}
        )
    # This process's cached answer goes now; Caller.superadmin reads the row for the rest.
    d.caller.rights.forget_user(user_id)
    return Response(status_code=204)


ROUTES = [
    Route("/api/tenants/superadmins", list_superadmins, methods=["GET"]),
    Route("/api/tenants/superadmins/{user_id}", add_superadmin, methods=["PUT"]),
    Route("/api/tenants/superadmins/{user_id}", remove_superadmin, methods=["DELETE"]),
]
INTERNAL_ROUTES = [
    Route("/internal/tenants/superadmins/sign-in", record_sign_in, methods=["POST"]),
    Route("/internal/tenants/superadmins/{user_id}", read_flags, methods=["GET"]),
]
