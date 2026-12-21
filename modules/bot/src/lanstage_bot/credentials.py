"""Writing the event's connection (contracts/bot.md, The event's connection): bring an own
application, rotate one of its credentials, or go back to the shared bot.

Both credentials are checked with Discord before anything is stored, outside the transaction;
the transaction then checks the revision again, so a change made meanwhile wins and this one is
`version_conflict`. The pool opens or closes the own client on its next tick, from the routes."""

from __future__ import annotations

import logging
import re
from typing import Any
from urllib.parse import urlsplit

import asyncpg
from lanstage_kit import KitError, SecretBox
from lanstage_kit.rights import Session
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import store
from .access import deps, event_admin
from .connection import view
from .deps import Deps
from .discord_api import DiscordRefused, text_field
from .guild import audit
from .lease import lease_key, runs_on
from .token_probe import PresenceIntentOff, ProbeFailed, held_elsewhere

log = logging.getLogger("lanstage_bot.credentials")

SNOWFLAKE = re.compile(r"^[0-9]{17,20}$")
DIGITS = re.compile(r"[0-9]{1,9}")
FIELDS = {"mode", "application_id", "bot_token", "client_secret", "revision"}


def bad(message: str, code: str = "invalid_request") -> KitError:
    return KitError(message, status=400, code=code)


def conflict(code: str, message: str) -> KitError:
    return KitError(message, status=409, code=code)


def _revision(value: Any) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise bad("revision: the connection's revision you read")
    return value


def parse(body: Any) -> dict[str, Any]:
    if not isinstance(body, dict) or not set(body) <= FIELDS:
        raise bad(f"an object with {', '.join(sorted(FIELDS))} only")
    mode = body.get("mode")
    if mode not in ("shared", "own"):
        raise bad("mode: shared or own")
    out: dict[str, Any] = {"mode": mode, "revision": _revision(body.get("revision"))}
    if mode == "shared":
        if set(body) & {"application_id", "bot_token", "client_secret"}:
            raise bad("the shared bot takes no application or credentials")
        return out
    app_id = body.get("application_id")
    if not isinstance(app_id, str) or not SNOWFLAKE.fullmatch(app_id):
        raise bad("application_id: the own application's id")
    out["application_id"] = app_id
    for name, low, high in (("bot_token", 50, 200), ("client_secret", 16, 128)):
        value = body.get(name)
        if value is None:
            continue
        if not isinstance(value, str) or not low <= len(value) <= high:
            raise bad(f"{name}: {low} to {high} characters")
        out[name] = value
    return out


async def _json(request: Request) -> Any:
    try:
        return await request.json()
    except ValueError:
        raise bad("the body is not JSON") from None


def _stale(row: Any, revision: int) -> None:
    if (0 if row is None else row["revision"]) != revision:
        raise conflict("version_conflict", "the connection changed since you read it")


async def _check_own(d: Deps, tenant: str, want: dict[str, Any]) -> list[str]:
    """Refusals that need no Discord, then both credentials with Discord; the names of what
    changes."""
    app_id = want["application_id"]
    if d.shared is not None and app_id == d.shared.application_id:
        raise conflict("application_reserved", "this is the platform's shared bot")
    async with d.db.tenant() as conn:
        row = await store.connection(conn)
        _stale(row, want["revision"])
        bound = await store.binding(conn)
        holder = await conn.fetchval(
            "SELECT tenant_id FROM bot_application_routes WHERE application_id = $1", app_id
        )
    same = row is not None and row["mode"] == "own" and row["application_id"] == app_id
    if holder is not None and holder != tenant:
        raise conflict("application_taken", "another event holds this application")
    if not same:
        if bound is not None:
            raise conflict("guild_bound", "unbind the guild before changing the application")
        if "bot_token" not in want or "client_secret" not in want:
            raise bad("a new application needs bot_token and client_secret")
    if same and "bot_token" not in want and "client_secret" not in want:
        raise bad("bot_token, client_secret or both: nothing else changes")
    changed = [] if same else ["mode", "application_id"]
    if row is not None and row["mode"] == "own" and not same:
        changed = ["application_id"]
    try:
        if "bot_token" in want:
            await d.discord.check_token(want["bot_token"], app_id)
            changed.append("bot_token")
        if "client_secret" in want:
            await d.discord.check_secret(app_id, want["client_secret"])
            changed.append("client_secret")
        # Every token entered, a rotated one of the event's own application too (#1284).
        if "bot_token" in want:
            await _one_token(d, app_id, want["bot_token"])
    except DiscordRefused as refused:
        if refused.code == "discord_unavailable":
            raise unavailable() from None
        raise bad("Discord refused the credential", refused.code) from None
    return changed


def unavailable() -> KitError:
    return KitError("Discord did not answer", status=503, code="discord_unavailable")


async def _one_token(d: Deps, app_id: str, token: str) -> None:
    """The one-token rule (ADR 0033): refuse a token another bot still holds a gateway session
    on, so the platform and an old bot never answer on one token at once."""
    lease = await d.keys.get(lease_key(app_id))
    if lease is not None and runs_on(lease, token):
        # The platform's own client runs on this very token (the event's application kept, or
        # just gone back to shared while the pool closes it within a tick): that session is ours,
        # and the token passed this check when it was first entered (#1258). Another token of
        # the same application is probed: the platform's session is not on it (#1284).
        return
    gateway = await d.discord.as_bot(token, "GET", "/gateway/bot")
    if gateway.status_code != 200:
        raise unavailable()
    url = text_field(gateway, "url")
    # Not a websocket address: connecting would fail outside the probe's errors, as a 500.
    # urlsplit refuses a broken host and `.port` a port that is no number, both as ValueError.
    try:
        parts = urlsplit(url)
        usable = parts.scheme in ("ws", "wss") and bool(parts.hostname) and parts.port != 0
    except ValueError:
        usable = False
    if not usable:
        raise unavailable()
    try:
        held = await held_elsewhere(d.gateway, url, token)
    except PresenceIntentOff:
        # The platform runs an own application without its privileged intents, those features
        # off (contracts/bot.md, Missing intents), so the token is not refused for this; the
        # switch's runbook stops the old bot first (README.md, The switch).
        log.info("the one-token check cannot run: the application has no Presence intent")
        return
    except ProbeFailed as failed:
        log.info("the one-token check could not run: %s", failed)
        raise unavailable() from None
    if held:
        raise conflict(
            "token_in_use", "another bot still runs on this token: stop it first, then try again"
        )


def _sealed(box: SecretBox, tenant: str, app_id: str, want: dict[str, Any]) -> dict[str, str]:
    """Only what the request brings; the other credential keeps its stored value."""
    out: dict[str, str] = {}
    if "bot_token" in want:
        out["bot_token"] = box.seal(want["bot_token"], store.token_aad(tenant, app_id))
    if "client_secret" in want:
        out["client_secret"] = box.seal(want["client_secret"], store.secret_aad(tenant, app_id))
    return out


async def _store_own(
    d: Deps, conn: Any, tenant: str, session: Session, want: dict[str, Any], changed: list[str]
) -> None:
    app_id = want["application_id"]
    row = await store.locked_connection(conn)
    _stale(row, want["revision"])
    # A bind takes the same row lock but never bumps the revision: the guard runs again here.
    same = row["mode"] == "own" and row["application_id"] == app_id
    if not same and await store.binding(conn) is not None:
        raise conflict("guild_bound", "unbind the guild before changing the application")
    sealed = _sealed(d.secrets, tenant, app_id, want)
    revision = want["revision"] + 1
    # key_version names the oldest key either credential is sealed under: a re-key sweep or the
    # retiring of a key trusts it, and a credential the request does not bring keeps its key.
    await conn.execute(
        "UPDATE bot_connections SET mode = 'own', application_id = $1,"
        " bot_token = COALESCE($2, bot_token), client_secret = COALESCE($3, client_secret),"
        " key_version = CASE WHEN $2::text IS NOT NULL AND $3::text IS NOT NULL THEN $4"
        " ELSE LEAST($4, key_version) END,"
        " updated_at = now(), updated_by = $5, revision = $6",
        app_id,
        sealed.get("bot_token"),
        sealed.get("client_secret"),
        min(d.secrets.key_version(value) for value in sealed.values()),
        session.user_id,
        revision,
    )
    await conn.execute(
        "DELETE FROM bot_application_routes WHERE tenant_id = $1 AND application_id <> $2",
        tenant,
        app_id,
    )
    try:
        await conn.execute(
            "INSERT INTO bot_application_routes (application_id, tenant_id) VALUES ($1, $2)"
            " ON CONFLICT (application_id) DO NOTHING",
            app_id,
            tenant,
        )
    except asyncpg.UniqueViolationError:
        raise conflict("application_taken", "another event holds this application") from None
    holder = await conn.fetchval(
        "SELECT tenant_id FROM bot_application_routes WHERE application_id = $1", app_id
    )
    if holder != tenant:  # another event took it between the check and this write
        raise conflict("application_taken", "another event holds this application")
    await _changed(d, conn, "own", app_id, changed, revision, session.user_id)


async def _changed(
    d: Deps,
    conn: Any,
    mode: str,
    app_id: str | None,
    changed: list[str],
    revision: int,
    actor: str | None,
) -> None:
    shown = app_id if app_id is not None else (d.shared.application_id if d.shared else None)
    data = {
        "mode": mode,
        "application_id": shown,
        "changed": changed,
        "revision": revision,
        "actor_user_id": actor,
    }
    await d.outbox.add(conn, "bot.connection.changed", data, version=1)


async def to_shared(d: Deps, conn: Any, revision: int, actor: str | None) -> list[str]:
    """Back to the shared bot in the caller's transaction: the credentials are erased and the
    application is free for another event. Returns what changed (nothing when already shared)."""
    row = await store.locked_connection(conn)
    _stale(row, revision)
    if row["mode"] == "shared":
        return []
    if await store.binding(conn) is not None:
        raise conflict("guild_bound", "unbind the guild before going back to the shared bot")
    # No user stays on a shared row: the user-deleted sweep then finds every user id through
    # the routes (lifecycle.py).
    await conn.execute(
        "UPDATE bot_connections SET mode = 'shared', application_id = NULL, bot_token = NULL,"
        " client_secret = NULL, key_version = NULL, updated_at = NULL, updated_by = NULL,"
        " revision = revision + 1"
    )
    await conn.execute(
        "DELETE FROM bot_application_routes WHERE application_id = $1", row["application_id"]
    )
    changed = ["mode", "application_id", "bot_token", "client_secret"]
    await _changed(d, conn, "shared", None, changed, row["revision"] + 1, actor)
    return changed


async def put_connection(request: Request) -> Response:
    d = deps(request)
    body = await _json(request)
    own = isinstance(body, dict) and body.get("mode") == "own"
    ctx, session = await event_admin(request, writable=own)  # shared also on an archived event
    want = parse(body)
    tenant = ctx["tenant_id"]
    if want["mode"] == "own":
        changed = await _check_own(d, tenant, want)
        async with d.db.tenant() as conn:
            await _store_own(d, conn, tenant, session, want, changed)
    else:
        async with d.db.tenant() as conn:
            changed = await to_shared(d, conn, want["revision"], session.user_id)
    return await _done(d, tenant, session, changed)


async def delete_connection(request: Request) -> Response:
    d = deps(request)
    raw = request.query_params.get("revision", "")
    if not DIGITS.fullmatch(raw):  # isdigit() takes digits such as "²" that int() refuses
        raise bad("revision: the connection's revision you read")
    ctx, session = await event_admin(request, writable=False)
    async with d.db.tenant() as conn:
        changed = await to_shared(d, conn, int(raw), session.user_id)
    return await _done(d, ctx["tenant_id"], session, changed)


async def _done(d: Deps, tenant: str, session: Session, changed: list[str]) -> Response:
    if changed:
        await audit(
            d, tenant, session.user_id, "bot.connection.changed", {"changed": changed}, "connection"
        )
    await d.outbox.flush(tenant)
    async with d.db.tenant() as conn:
        return JSONResponse(await view(d, conn))


ROUTES = [
    Route("/api/bot/connection", put_connection, methods=["PUT"]),
    Route("/api/bot/connection", delete_connection, methods=["DELETE"]),
]
