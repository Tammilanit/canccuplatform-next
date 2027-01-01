"""The event's Finals connection (D19 A; contracts/bot.md, Finals): the mini tourney's address,
the address people open and its key, set on the Discord page's Finals tab, and whether this bot
answers `/finals` (#1722: off by default, and off again with a new connection).

- Saved only after a test passed: the key opens the app's provider status and the seasons read
  answers the app's shape (422 `finals_test_failed` with `error.test`, nothing saved). The test
  outside any transaction, so a slow app never holds a row.
- The key is the provider secret `finals` (providers.py), sealed and never shown. A save without
  a key keeps the stored one only for the same address: a new address gets the key typed again
  (422 `key_required`), so the stored key never goes to an address it was not tested with.
- A new address is a new app: what the reader saw and told of the old one goes. A new key at the
  same address keeps it, but its activity marks go (finals_reader.py).
- The rights of the bot's settings (O5), under the event's admin-access rule; audited without
  the key. 10 tests per event per 10 minutes, saves included (429 `rate_limited`)."""

from __future__ import annotations

import json
import logging
from typing import Any

from lanstage_kit import KitError, MissingRight
from lanstage_kit.access import check_admin_access, tailscale_cidrs
from lanstage_kit.rights import Session
from lanstage_kit.settings_rights import may_read_settings, may_write_settings
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .access import archived, client_ip, deps, tenant_of
from .deps import Deps
from .finals_app import FinalsError, origin
from .finals_settings import COMMAND, HIGH, LOW, MINUTES, SHOW, screens
from .finals_view import Nonsense, view
from .guild import audit, check_key, in_background
from .providers import FINALS, MAX_SECRET, bearer, secret_aad
from .stats import write_settings

log = logging.getLogger("lanstage_bot.finals_connection")
PROVIDER = FINALS
TESTS_PER_WINDOW = 10
TEST_WINDOW_MS = 10 * 60 * 1000


class FinalsTestFailed(KitError):
    status = 422
    code = "finals_test_failed"

    def __init__(self, step: str, code: str) -> None:
        super().__init__(f"the Finals test failed at {step} ({code}); nothing was saved")
        self.test = {"step": step, "code": code}

    def to_body(self) -> dict[str, Any]:
        body = super().to_body()
        body["error"]["test"] = self.test
        return body


async def _session(request: Request, *, write: bool, writable: bool = True) -> tuple[Any, Session]:
    ctx = tenant_of(request)
    session = await deps(request).rights.session(request.headers.get("cookie"))
    allowed = may_write_settings if write else may_read_settings
    if not allowed(session.rights, "bot"):
        raise MissingRight("needs the bot's settings right")
    if write:
        check_admin_access(ctx, client_ip(request), tailscale_cidrs())
        if writable and ctx["status"] == "archived":
            raise archived()
    return ctx, session


async def stored(d: Deps, tenant: str) -> dict[str, Any] | None:
    async with d.db.tenant(tenant) as conn:
        row = await conn.fetchrow(
            "SELECT address, public_address, tested_at, revision, command"
            " FROM bot_finals_connections"
        )
    return None if row is None else dict(row)


async def state(d: Deps, tenant: str) -> dict[str, Any] | None:
    async with d.db.tenant(tenant) as conn:
        row = await conn.fetchrow(
            "SELECT view, checked_at, answered_at, failing_since, failure, last_activity_at"
            " FROM bot_finals_state"
        )
    if row is None:
        return None
    found = dict(row)
    found["view"] = None if row["view"] is None else json.loads(row["view"])  # jsonb is text here
    return found


async def _body(request: Request) -> dict[str, Any]:
    try:
        body = await request.json()
    except ValueError as exc:
        raise KitError("a JSON body", status=400, code="invalid_request") from exc
    if not isinstance(body, dict):
        raise KitError("a JSON object", status=400, code="invalid_request")
    return body


async def put_connection(request: Request) -> Response:
    ctx, session = await _session(request, write=True)
    d, tenant = deps(request), ctx["tenant_id"]
    body = await _body(request)
    address = origin(body.get("address"))
    if address is None:
        raise KitError("address: an https address", status=400, code="invalid_request")
    public = body.get("public_address")
    if public not in (None, ""):
        public = origin(public)
        if public is None:
            raise KitError("public_address: an https address", status=400, code="invalid_request")
    key = body.get("key")
    if key is not None and (not isinstance(key, str) or not key.strip() or len(key) > MAX_SECRET):
        raise KitError(f"key: 1 to {MAX_SECRET} characters", status=400, code="invalid_request")
    old = await stored(d, tenant)
    if key is None:
        # The stored key goes only to the address it was tested with.
        if old is None or old["address"] != address:
            raise KitError("type the key for a new address", status=422, code="key_required")
        key = await bearer(d, tenant, PROVIDER)
        if key is None:
            raise KitError("type the key again", status=422, code="key_required")
    if await d.keys.incr(f"bot:finals:tests:{tenant}", TEST_WINDOW_MS) > TESTS_PER_WINDOW:
        raise KitError(
            "too many tests, try again in a few minutes", status=429, code="rate_limited"
        )
    try:
        answer = await d.finals.test(address, key)
        if answer is not None:
            view(answer)
    except FinalsError as exc:
        await audit(
            d,
            tenant,
            session.user_id,
            "bot.finals.tested",
            {"address": address, "result": f"{exc.step}:{exc.code}"},
            "finals",
        )
        raise FinalsTestFailed(exc.step, exc.code) from exc
    except Nonsense as exc:
        raise FinalsTestFailed("answer", "nonsense") from exc
    now, moved = d.now(), old is not None and old["address"] != address
    rekeyed = not moved and old is not None and key != await bearer(d, tenant, PROVIDER)
    sealed = d.secrets.seal(key, secret_aad(tenant, PROVIDER))
    async with d.db.tenant(tenant) as conn:
        await conn.execute(
            "INSERT INTO bot_finals_connections (address, public_address, tested_at)"
            " VALUES ($1, $2, $3) ON CONFLICT (tenant_id) DO UPDATE SET address = $1,"
            " public_address = $2, tested_at = $3,"
            " revision = bot_finals_connections.revision + 1",
            address,
            public or None,
            now,
        )
        await conn.execute(
            "INSERT INTO bot_provider_secrets (provider, secret, updated_at) VALUES ($1, $2, $3)"
            " ON CONFLICT (tenant_id, provider) DO UPDATE SET secret = $2, updated_at = $3",
            PROVIDER,
            sealed,
            now,
        )
        if moved:  # another app: its first read tells nothing old
            await conn.execute("DELETE FROM bot_finals_state")
            await conn.execute("DELETE FROM bot_finals_told")
            await conn.execute("DELETE FROM bot_finals_posts")
        elif rekeyed:  # the marks were digested with the old key: they compare with nothing
            await conn.execute("UPDATE bot_finals_state SET marks = 'null'::jsonb")
        await conn.execute(
            "INSERT INTO bot_finals_routes (tenant_id, due_at) VALUES ($1, $2)"
            " ON CONFLICT (tenant_id) DO UPDATE SET due_at = $2",
            tenant,
            now,
        )
    changes = {
        "address": address,
        "public_address": public or None,
        "key": "replaced" if body.get("key") is not None else "kept",
    }
    await audit(d, tenant, session.user_id, "bot.finals.connection.set", changes, "finals")
    await _first_read(d, tenant)
    return JSONResponse(await connection_view(d, tenant))


async def _first_read(d: Deps, tenant: str) -> None:
    """The first read right after a save, so the tab shows the season at once; a failure is the
    reader's to retry."""
    from . import finals_reader  # it reads the connection from here

    try:
        await finals_reader.read(d, tenant)
    except Exception:
        log.exception("the first Finals read of %s failed", tenant)


async def delete_connection(request: Request) -> Response:
    ctx, session = await _session(request, write=True, writable=False)
    d, tenant = deps(request), ctx["tenant_id"]
    async with d.db.tenant(tenant) as conn:
        gone = await conn.fetchrow("DELETE FROM bot_finals_connections RETURNING command")
        await conn.execute("DELETE FROM bot_provider_secrets WHERE provider = $1", PROVIDER)
        await conn.execute("DELETE FROM bot_finals_state")
        await conn.execute("DELETE FROM bot_finals_told")
        await conn.execute("DELETE FROM bot_finals_posts")
        await conn.execute("DELETE FROM bot_finals_routes WHERE tenant_id = $1", tenant)
    if gone is not None:
        await audit(d, tenant, session.user_id, "bot.finals.connection.cleared", {}, "finals")
        if gone["command"]:
            in_background(_registered(d, ctx))
    return Response(status_code=204)


async def put_command(request: Request) -> Response:
    """`/finals` on or off for the event: the server's commands are written again at once."""
    ctx, session = await _session(request, write=True)
    d, tenant = deps(request), ctx["tenant_id"]
    on = (await _body(request)).get("on")
    if not isinstance(on, bool):
        raise KitError("on: true or false", status=400, code="invalid_request")
    async with d.db.tenant(tenant) as conn:
        was = await conn.fetchval("SELECT command FROM bot_finals_connections FOR UPDATE")
        if was is not None:
            await conn.execute("UPDATE bot_finals_connections SET command = $1", on)
    if was is None:
        raise KitError("connect the mini tourney first", status=409, code="not_connected")
    if was != on:
        changes = {"command": on}
        await audit(d, tenant, session.user_id, "bot.finals.command.set", changes, "finals")
        in_background(_registered(d, ctx))
    return JSONResponse(await connection_view(d, tenant))


async def _registered(d: Deps, ctx: Any) -> None:
    """The server's commands after a switch, in the background like the admin's sync: a failure
    shows on the Commands tab as `failed` and the next start writes them again."""
    from . import commands  # commands → /finals → this module's readers: a cycle

    try:
        await commands.register(d, ctx)
    except Exception:
        log.exception("registering the commands of %s failed", ctx["tenant_id"])


async def connection_view(d: Deps, tenant: str) -> dict[str, Any]:
    """`FinalsConnection`: the addresses, whether a key is set (never the key), and what the
    reader last saw."""
    conn = await stored(d, tenant)
    if conn is None:
        return {"connected": False}
    seen = await state(d, tenant) or {}
    season = (seen.get("view") or {}).get("season")
    return {
        "connected": True,
        "address": conn["address"],
        "public_address": conn["public_address"],
        "key_set": await bearer(d, tenant, PROVIDER) is not None,
        "command": conn["command"],
        "tested_at": _iso(conn["tested_at"]),
        "checked_at": _iso(seen.get("checked_at")),
        "answered_at": _iso(seen.get("answered_at")),
        "failing_since": _iso(seen.get("failing_since")),
        "season": None
        if season is None
        else {k: season[k] for k in ("id", "name", "state", "capacity", "signed_up")},
    }


def _iso(value: Any) -> str | None:
    return None if value is None else value.isoformat().replace("+00:00", "Z")


async def put_screens(request: Request) -> Response:
    """Finals on the screens: the bot's settings, written through admin's settings API."""
    ctx, session = await _session(request, write=True)
    body = await _body(request)
    values: dict[str, Any] = {}
    show = body.get("show")
    if not isinstance(show, bool):
        raise KitError("show: true or false", status=400, code="invalid_request")
    values[SHOW] = show
    for key in MINUTES:
        value = body.get(key.removeprefix("finals_"))
        if isinstance(value, bool) or not isinstance(value, int) or not LOW <= value <= HIGH:
            raise KitError(f"{key}: {LOW} to {HIGH} minutes", status=400, code="invalid_request")
        values[key] = value
    await write_settings(deps(request), values, session.user_id)
    return JSONResponse(await screens(deps(request), ctx["tenant_id"]))


async def put_discord(request: Request) -> Response:
    """The Finals tab's `/finals` switch: one bot at a time in a server (contracts/bot.md). It
    decides whether the `finals` channel is needed, so the kept setup check goes."""
    ctx, session = await _session(request, write=True)
    command = (await _body(request)).get("command")
    if not isinstance(command, bool):
        raise KitError("command: true or false", status=400, code="invalid_request")
    d = deps(request)
    await write_settings(d, {COMMAND: command}, session.user_id)
    async with d.db.tenant(ctx["tenant_id"]) as conn:
        guild = await conn.fetchval("SELECT guild_id FROM bot_bindings")
    if guild is not None:
        await d.keys.delete(check_key(ctx["tenant_id"], guild))
    return JSONResponse({"command": command})


async def get_connection(request: Request) -> Response:
    ctx, _ = await _session(request, write=False)
    return JSONResponse(await connection_view(deps(request), ctx["tenant_id"]))


ROUTES = [
    Route("/api/bot/finals/connection", get_connection, methods=["GET"]),
    Route("/api/bot/finals/connection", put_connection, methods=["PUT"]),
    Route("/api/bot/finals/connection", delete_connection, methods=["DELETE"]),
    Route("/api/bot/finals/screens", put_screens, methods=["PUT"]),
    Route("/api/bot/finals/command", put_command, methods=["PUT"]),
    Route("/api/bot/finals/discord", put_discord, methods=["PUT"]),
]
