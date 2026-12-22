"""The platform guild (#1303; O6, U16 of the step 10 plan; contracts/bot.md, The platform guild):
the one guild where the shared bot posts the platform's alerts and answers `/platform status`
with the stack's view, for superadmins. No event owns it.

The superadmin binds it on the superadmin hostname, once: a guild the shared bot is in and no
event has bound, with a text channel of that guild for the alerts and, optionally, a role of it to
mention on Down. The bind writes the guild's one command, `/platform`; it is audited as a platform
entry. Acknowledge and Mute 1 h on a platform alert, and `/platform status` there, ask admin for a
superadmin with two-factor (alert_admin.py); every answer is private."""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import datetime
from typing import Any

from lanstage_kit import KitError
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .access import deps
from .alert_admin import AlertAdmin
from .alert_sender import PLATFORM_KEY
from .bind import guild_lock
from .deps import Deps
from .discord_api import DiscordRefused
from .framework import NeedsSignIn, Refused, Unreachable
from .guard import guarded
from .platform_command import incident_line
from .purposes import SNOWFLAKE, TYPES

log = logging.getLogger("lanstage_bot.platform_guild")
COMMAND = {
    "name": "platform",
    "type": 1,
    "description": "The platform's stack (superadmins)",
    "options": [{"type": 1, "name": "status", "description": "The stack now (only you see it)"}],
}
DEFERRED, EPHEMERAL = 5, 64
SAID = {
    "superadmin_required": "Only a superadmin may do this here.",
    "mfa_required": "Turn on two-factor on your Discord account first.",
    "incident_closed": "It is back already: there is nothing to ack or mute.",
    "not_found": "That is no open platform incident.",
}


def _bad(message: str) -> KitError:
    return KitError(message, status=400, code="invalid_request")


async def _read(d: Deps) -> dict[str, Any] | None:
    async with d.db.platform() as conn:
        row = await conn.fetchrow(
            "SELECT guild_id, alerts_channel_id, alert_role_id, bound_by, bound_at"
            " FROM bot_platform_binding"
        )
    if row is None:
        return None
    return {**dict(row), "bound_at": row["bound_at"].isoformat()}


async def _commands(d: Deps, guild: str, body: list[dict[str, Any]]) -> bool:
    assert d.shared is not None
    path = f"/applications/{d.shared.application_id}/guilds/{guild}/commands"
    try:
        answer = await d.discord.as_bot(d.shared.token, "PUT", path, body)
    except DiscordRefused:
        return False
    return answer.status_code < 300


async def _check(d: Deps, guild: str, channel: str, role: str | None) -> None:
    """The shared bot is in the guild, no event holds it, the channel and role are its own."""
    async with d.db.platform() as conn:
        if await conn.fetchval("SELECT 1 FROM bot_guild_routes WHERE guild_id = $1", guild):
            raise KitError("an event has bound that guild", status=409, code="guild_bound")
    assert d.shared is not None
    token = d.shared.token
    try:
        found = await d.discord.as_bot(token, "GET", f"/guilds/{guild}/channels")
        roles = await d.discord.as_bot(token, "GET", f"/guilds/{guild}/roles")
    except DiscordRefused as exc:
        raise KitError("Discord did not answer", status=503, code="discord_unavailable") from exc
    if found.status_code >= 400 or roles.status_code >= 400:
        raise KitError("the shared bot is not in that guild", status=400, code="bot_not_in_guild")
    channels = {str(c["id"]): c for c in found.json()}
    if channel not in channels or channels[channel].get("type") not in TYPES["channel"]:
        raise _bad("alerts_channel_id: a text channel of that guild")
    if role is not None and (role == guild or role not in {str(r["id"]) for r in roles.json()}):
        raise _bad("alert_role_id: a role of that guild, not @everyone")


def _ids(body: Any) -> tuple[str, str, str | None]:
    if not isinstance(body, dict):
        raise _bad("a JSON object")
    guild, channel, role = (
        body.get("guild_id"),
        body.get("alerts_channel_id"),
        body.get("alert_role_id"),
    )
    for name, value in (("guild_id", guild), ("alerts_channel_id", channel)):
        if not isinstance(value, str) or not SNOWFLAKE.fullmatch(value):
            raise _bad(f"{name}: a Discord id")
    if role is not None and (not isinstance(role, str) or not SNOWFLAKE.fullmatch(role)):
        raise _bad("alert_role_id: a Discord id or null")
    return guild, channel, role  # type: ignore[return-value]


async def _superadmin(request: Request) -> tuple[Deps, str]:
    d = deps(request)
    d.hosts.require_superadmin_host(request)
    session = await d.rights.require_superadmin(request.headers.get("cookie"))
    if d.shared is None:
        raise KitError("no shared bot on this platform", status=503, code="discord_not_configured")
    return d, session.user_id


async def _audit(d: Deps, user: str, action: str, changes: dict[str, Any]) -> None:
    try:
        await d.audit.append(
            None, user, action, {"type": "platform_binding", "id": "platform"}, changes, None
        )
    except Exception:
        log.warning("auditing %s failed", action, exc_info=True)


async def get_binding(request: Request) -> Response:
    d, _ = await _superadmin(request)
    return JSONResponse({"binding": await _read(d)})


async def put_binding(request: Request) -> Response:
    d, user = await _superadmin(request)
    try:
        body = await request.json()
    except ValueError:
        body = None
    guild, channel, role = _ids(body)
    await _check(d, guild, channel, role)
    was = await _read(d)
    async with d.db.platform() as conn:
        # Again under the guild's lock an event's bind takes (bind.py): one finishing meanwhile
        # is seen here, or it sees this binding.
        await conn.execute("SELECT pg_advisory_xact_lock(hashtext($1))", guild_lock(guild))
        if await conn.fetchval("SELECT 1 FROM bot_guild_routes WHERE guild_id = $1", guild):
            raise KitError("an event has bound that guild", status=409, code="guild_bound")
        await conn.execute(
            "INSERT INTO bot_platform_binding"
            " (guild_id, alerts_channel_id, alert_role_id, bound_by, bound_at)"
            " VALUES ($1, $2, $3, $4, $5) ON CONFLICT (only_row) DO UPDATE SET"
            " guild_id = EXCLUDED.guild_id, alerts_channel_id = EXCLUDED.alerts_channel_id,"
            " alert_role_id = EXCLUDED.alert_role_id, bound_by = EXCLUDED.bound_by,"
            " bound_at = EXCLUDED.bound_at",
            guild,
            channel,
            role,
            user,
            d.now(),
        )
    if was is not None and was["guild_id"] != guild:
        await _commands(d, was["guild_id"], [])
    registered = await _commands(d, guild, [COMMAND])
    old = None if was is None else was["guild_id"]
    await _audit(d, user, "bot.platform_binding.set", {"guild_id": {"old": old, "new": guild}})
    return JSONResponse({"binding": await _read(d), "commands_registered": registered})


async def delete_binding(request: Request) -> Response:
    d, user = await _superadmin(request)
    was = await _read(d)
    if was is not None:
        async with d.db.platform() as conn:
            await conn.execute("DELETE FROM bot_platform_binding")
        await _commands(d, was["guild_id"], [])
        changes = {"guild_id": {"old": was["guild_id"], "new": None}}
        await _audit(d, user, "bot.platform_binding.cleared", changes)
    return Response(status_code=204)


ROUTES = [
    Route("/api/bot/platform/binding", get_binding, methods=["GET"]),
    Route("/api/bot/platform/binding", put_binding, methods=["PUT"]),
    Route("/api/bot/platform/binding", delete_binding, methods=["DELETE"]),
]


def stack_view(status: dict[str, Any], link: str | None) -> dict[str, Any]:
    parts = status.get("parts") or []
    bad = [p for p in parts if p.get("status") != "ok"]
    title = (
        f"Stack: {len(parts)} parts ok" if not bad else f"Stack: {len(bad)} of {len(parts)} not ok"
    )
    lines = [f"{p['name']}: {'down' if p['status'] == 'down' else 'slow'}" for p in bad]
    lines.append(f"Live events: {status.get('live_events', 0)}")
    incidents = status.get("incidents") or []
    lines.append("Open platform incidents: none" if not incidents else "Open platform incidents:")
    lines += [incident_line(i) for i in incidents]
    versions = status.get("versions") or []
    if versions:
        lines.append(f"Version {', '.join(versions)}")
    window = "sent now" if status.get("in_window") else "not sent now: outside the alert window"
    lines.append(f"Platform alerts are {window}.")
    buttons = []
    if link:
        buttons = [{"type": 2, "style": 5, "label": "Open stack health", "url": link}]
    return {
        "embeds": [{"title": title, "description": "\n".join(lines)}],
        "components": [{"type": 1, "components": buttons}] if buttons else [],
        "flags": EPHEMERAL,
    }


class PlatformGuild:
    """The platform guild's interactions on the shared client: `/platform status` and the alert
    buttons, each answered privately after a deferral."""

    def __init__(self, d: Deps, admin: AlertAdmin | None, rest: Callable[[], Any]) -> None:
        self._d = d
        self._admin = admin
        self._rest = rest

    async def __call__(self, event: str, data: dict[str, Any]) -> None:
        rest, app = self._rest(), self._d.shared
        if app is None:
            return
        callback = f"/interactions/{data['id']}/{data['token']}/callback"
        await rest.request("POST", callback, json={"type": DEFERRED, "data": {"flags": EPHEMERAL}})
        user = str(((data.get("member") or {}).get("user") or data.get("user") or {}).get("id"))
        try:
            answer = await self._answer(data, user)
        except NeedsSignIn:
            answer = {"content": "Sign in once on the superadmin hostname to act from Discord."}
        except Refused as exc:
            answer = {"content": SAID.get(exc.code, "That did not work. Try again later.")}
        except Unreachable:
            answer = {"content": "The platform is not reachable right now. Try again in a moment."}
        path = f"/webhooks/{app.application_id}/{data['token']}/messages/@original"
        await rest.request("PATCH", path, json=guarded({"flags": EPHEMERAL, **answer}))

    async def _answer(self, data: dict[str, Any], user: str) -> dict[str, Any]:
        if self._admin is None:
            raise Unreachable()
        superadmin = self._d.hosts.superadmin if self._d.hosts else None
        if data.get("type") == 2:
            status = await self._admin.platform("GET", "/internal/admin/platform/status", user)
            return stack_view(status, f"https://{superadmin}/admin/stack" if superadmin else None)
        custom_id = str((data.get("data") or {}).get("custom_id") or "")
        keys = self._d.components
        found = None if keys is None else keys.read(custom_id, PLATFORM_KEY, self._d.now(), None)
        if found is None or found.step not in ("ack", "mute"):
            return {"content": "This button is old. Run the command again."}
        path = f"/internal/admin/platform/incidents/{found.args}/{found.step}"
        await self._admin.platform("POST", path, user)
        if found.step == "ack":
            return {"content": "Acked: the reminders stop."}
        return {"content": f"Muted for 1 hour, until <t:{int(_in_an_hour(self._d.now()))}:t>."}


def _in_an_hour(now: datetime) -> float:
    return now.timestamp() + 3600
