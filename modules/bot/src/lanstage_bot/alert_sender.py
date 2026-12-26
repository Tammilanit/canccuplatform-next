"""Alerts in Discord, what is shown (#1303; U3 B, L4, L5, O3 of the step 10 plan; contracts/bot.md,
Alerts in Discord): one living message per incident in the `alerts` purpose's channel (the
platform binding's for the platform), edited in place; a reminder is a reply under it; the
`alert_role` purpose's role is mentioned on the first post of a Down incident only. One sender per
client, in the container that holds the client's lease, so every send goes through the event's
own queue.

Each queued event is claimed from admin first: a claim the webhook fallback already has is only
taken off the queue, so the two never both send it. Discord refusing for good (the channel gone,
no right to post) gives the event back to admin, whose webhook may carry it; a passing refusal
(rate limit, outage) keeps it claimed and queued for the next tick. Without an alert channel
nothing is claimed: admin's webhook carries the event after its minute.

At most 10 new messages per audience in 10 minutes (O3); past them one digest message stands for
the rest, its count edited in place. Edits are no new message. The count is the sender's own, so a
client that moves to another container starts it again."""

from __future__ import annotations

import asyncio
import logging
from collections import deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from lanstage_kit.access import TenantContext
from lanstage_kit.alert_message import digest, embed, is_open, reminder

from . import alert_posts, enabled, platform_commands
from .alert_admin import AlertAdmin
from .alert_posts import Post, Scope
from .deps import Deps
from .framework import Unreachable
from .guard import guarded
from .ready_message import ready_embed
from .rest import RestError
from .router import Directory

log = logging.getLogger("lanstage_bot.alert_sender")

PLATFORM_KEY = ":platform"
"""What a platform alert's buttons are signed for: no event's id has a colon."""
COMMAND = "platform"
"""The buttons belong to `/platform` (platform_command.py), which answers them."""
TICK_S = 3.0
CAP = 10
CAP_WINDOW = timedelta(minutes=10)
FIRSTS = ("admin.alert.opened",)
"""An incident's first event; a reminder with `first` is the first of one told late."""


class _NotNow(Exception):
    """Discord cannot take it now: the event stays claimed and queued for the next tick."""


def _retry_later(exc: RestError) -> bool:
    return exc.status in (0, 401, 429) or exc.status >= 500


@dataclass
class _Digest:
    channel_id: str
    message_id: str
    count: int
    since: datetime


class AlertSender:
    def __init__(
        self, d: Deps, application_id: str, directory: Directory, admin: AlertAdmin | None
    ) -> None:
        self._d = d
        self._app = application_id
        self._directory = directory
        self._admin = admin
        self._task: asyncio.Task[None] | None = None
        self._new: dict[str, deque[datetime]] = {}
        self._digests: dict[str, _Digest] = {}
        self._swept: datetime | None = None
        self.rest: Any = None
        """The client's RestClient, set once the client exists."""
        self.ready: Callable[[], bool] = lambda: False

    @property
    def shared(self) -> bool:
        return self._d.shared is not None and self._app == self._d.shared.application_id

    async def tick(self) -> None:
        if self.rest is None or not self.ready() or self._admin is None:
            return
        try:
            served = await self._directory.guilds_of(self._app)
        except Exception:
            log.exception("reading the guild routes of application %s failed", self._app)
            return
        scopes: list[Scope] = list(served)
        if self.shared:
            scopes.append(None)
            await self._sweep()
        for scope in scopes:
            try:
                # Per scope, as living.py does: tenants being away for one tick only holds
                # that event's alerts, never the platform's or the next event's.
                ctx = None if scope is None else await self._directory.context(scope, fresh=True)
                # The bot switched off (#745) claims none: admin's webhook carries them.
                if scope is not None and not enabled.serving(ctx):
                    continue
                await self.flush(scope, ctx)
            except _NotNow:
                log.info("alerts of %s wait for Discord or admin", scope or "the platform")
            except Exception:
                log.exception("showing the alerts of %s failed", scope or "the platform")

    async def _sweep(self) -> None:
        """The `/platform` writes still owed (platform_commands.py), once a minute, here: the
        shared client's sender runs in one container only."""
        now = self._d.now()
        if self._swept is not None and now - self._swept < platform_commands.SWEEP:
            return
        self._swept = now
        try:
            await platform_commands.sweep(self._d)
        except Exception:
            log.exception("writing the owed /platform commands failed")

    async def _target(self, scope: Scope) -> tuple[str | None, str | None]:
        """(the alert channel, the role to mention on Down)."""
        if scope is None:
            async with self._d.db.platform() as conn:
                row = await conn.fetchrow(
                    "SELECT alerts_channel_id, alert_role_id FROM bot_platform_binding"
                )
            return (None, None) if row is None else (row[0], row[1])
        async with self._d.db.tenant(scope) as conn:
            if await conn.fetchval("SELECT guild_id FROM bot_bindings") is None:
                return None, None
            rows = await conn.fetch(
                "SELECT purpose, target_id FROM bot_purposes"
                " WHERE purpose IN ('alerts', 'alert_role')"
            )
        picked = {r["purpose"]: r["target_id"] for r in rows}
        return picked.get("alerts"), picked.get("alert_role")

    async def flush(self, scope: Scope, ctx: TenantContext | None) -> None:
        posts = await alert_posts.waiting(self._d, scope)
        if not posts or self._admin is None:
            return
        channel, role = await self._target(scope)
        if channel is None:
            return  # no alert channel: admin's webhook carries them
        for post in posts:
            if alert_posts.is_ready(post):
                await self._show_ready(scope, ctx, post, channel)
                continue
            for item in list(post.pending):
                event_id = item["event_id"]
                if alert_posts.stale(item, self._d.now()):
                    # Given back, as an earlier tick may have claimed it, then dropped.
                    await self._release(scope, event_id)
                    keep = post.channel_id or channel
                    await alert_posts.shown(self._d, scope, post, event_id, keep, post.message_id)
                    continue
                if not await self._admin.claim(scope, event_id):
                    keep = post.channel_id or channel
                    await alert_posts.shown(self._d, scope, post, event_id, keep, post.message_id)
                    continue
                try:
                    message_id = await self._show(scope, ctx, post, item, channel, role)
                except RestError as exc:
                    log.warning("Discord refused an alert (%s); admin's webhook may", exc.status)
                    await self._release(scope, event_id)
                    message_id = post.message_id if post.channel_id == channel else None
                await alert_posts.shown(self._d, scope, post, event_id, channel, message_id)

    async def _show_ready(
        self, scope: Scope, ctx: TenantContext | None, post: Post, channel: str
    ) -> None:
        """A reminder before the doors open (#1602): one new message, never claimed (admin keeps
        no delivery of it and no webhook carries it), pinging nobody. One more than an hour past
        its due time, or that Discord refuses for good, is dropped: old news is no reminder."""
        for item in list(post.pending):
            message_id = None
            if not alert_posts.stale_ready(item, self._d.now()):
                body: dict[str, Any] = {"embeds": [ready_embed(item.get("data") or {})]}
                host = None if ctx is None else ctx["primary_hostname"]
                if host is not None and self._d.hosts is not None:
                    link = self._d.hosts.event_url(host, "/admin/")
                    button = {"type": 2, "style": 5, "label": "Open the control center"}
                    body["components"] = [{"type": 1, "components": [button | {"url": link}]}]
                path = f"/channels/{channel}/messages"
                try:
                    posted = await self._send(scope, "POST", path, guarded(body))
                    message_id = str(posted["id"])
                except RestError as exc:
                    log.warning("Discord refused a reminder (%s); it is dropped", exc.status)
            await alert_posts.shown(self._d, scope, post, item["event_id"], channel, message_id)

    async def _release(self, scope: Scope, event_id: str) -> None:
        assert self._admin is not None
        try:
            await self._admin.release(scope, event_id)
        except Unreachable as missed:
            # Kept queued and claimed: the next tick's claim finds it the bot's and gives it
            # back again.
            raise _NotNow("release") from missed

    async def _send(self, scope: Scope, method: str, path: str, body: Any = None) -> Any:
        try:
            return await self.rest.request(method, path, tenant=scope, json=body)
        except RestError as exc:
            if _retry_later(exc) or exc.code != "discord_error":
                raise _NotNow(exc.code) from exc
            raise

    def _link(self, scope: Scope, ctx: TenantContext | None, incident: str) -> str | None:
        hosts = self._d.hosts
        if scope is None:
            superadmin = hosts.superadmin if hosts is not None else None
            return f"https://{superadmin}/admin/stack/incidents/{incident}" if superadmin else None
        host = None if ctx is None else ctx["primary_hostname"]
        if host is None or hosts is None:
            return None
        return hosts.event_url(host, f"/admin/health-view/incidents/{incident}")

    def _buttons(
        self, scope: Scope, ctx: TenantContext | None, view: dict[str, Any]
    ) -> list[dict[str, Any]]:
        incident = str(view.get("id") or "")
        buttons: list[dict[str, Any]] = []
        keys = self._d.components
        if is_open(view) and keys is not None:
            key, now = PLATFORM_KEY if scope is None else scope, self._d.now()
            if not view.get("acked"):
                ack = keys.make(key, COMMAND, "ack", incident, now)
                buttons.append({"type": 2, "style": 1, "label": "Acknowledge", "custom_id": ack})
            mute = keys.make(key, COMMAND, "mute", incident, now)
            buttons.append({"type": 2, "style": 2, "label": "Mute 1 h", "custom_id": mute})
        link = self._link(scope, ctx, incident)
        if link is not None:
            buttons.append({"type": 2, "style": 5, "label": "Open in admin", "url": link})
        return [{"type": 1, "components": buttons}] if buttons else []

    def _room(self, scope: Scope) -> bool:
        """Whether the audience may get another new message now (O3), counting it if so."""
        now = self._d.now()
        sent = self._new.setdefault(scope or PLATFORM_KEY, deque())
        while sent and now - sent[0] >= CAP_WINDOW:
            sent.popleft()
        if len(sent) >= CAP:
            return False
        sent.append(now)
        return True

    async def _digest(self, scope: Scope, channel: str) -> None:
        key, now = scope or PLATFORM_KEY, self._d.now()
        held = self._digests.get(key)
        if held is not None and held.channel_id == channel and now - held.since < CAP_WINDOW:
            body = guarded({"embeds": [digest(held.count + 1)]})
            path = f"/channels/{channel}/messages/{held.message_id}"
            try:
                await self._send(scope, "PATCH", path, body)
                held.count += 1
                return
            except RestError as exc:
                if exc.status != 404:
                    raise
        posted = await self._send(
            scope, "POST", f"/channels/{channel}/messages", guarded({"embeds": [digest(1)]})
        )
        self._digests[key] = _Digest(channel, str(posted["id"]), 1, now)

    async def _acker(self, view: dict[str, Any]) -> str | None:
        """Who acked as a user mention (their name in Discord, a ping to nobody), when their
        platform account has a Discord id; else None and the message says "Someone"."""
        user = view.get("acked_by")
        if not view.get("acked") or not isinstance(user, str):
            return None
        try:
            discord_id = await self._d.users.discord_id(user)
        except Exception:
            log.warning("reading who acked an alert failed; the message says someone")
            return None
        return f"<@{discord_id}>" if discord_id else None

    async def _show(
        self,
        scope: Scope,
        ctx: TenantContext | None,
        post: Post,
        item: dict[str, Any],
        channel: str,
        role: str | None,
    ) -> str | None:
        """Show one event; the incident's message id afterwards."""
        view, data = post.view, item.get("data") or {}
        message_id = post.message_id if post.channel_id == channel else None
        body: dict[str, Any] = {
            "embeds": [embed(view, await self._acker(view))],
            "components": self._buttons(scope, ctx, view),
        }
        reminded = item["type"] == "admin.alert.reminded"
        if message_id is not None and reminded and not data.get("first"):
            if not self._room(scope):
                await self._digest(scope, channel)
                return message_id
            reply = {
                "content": reminder(data),
                "message_reference": {"message_id": message_id, "fail_if_not_exists": False},
            }
            await self._send(scope, "POST", f"/channels/{channel}/messages", guarded(reply))
            return message_id
        if message_id is not None:
            try:
                path = f"/channels/{channel}/messages/{message_id}"
                # The role's mention is the first post's only (frame 04): an edit takes it off.
                await self._send(scope, "PATCH", path, guarded(body | {"content": ""}))
                return message_id
            except RestError as exc:
                if exc.status != 404:
                    raise
                log.info("an alert's message is gone; posting it again")
        # The incident's first post only (contracts/bot.md): a message posted again after a 404
        # or a channel change, or a later event posted new because the webhook carried the
        # first, pings nobody, acked or not. A first event the digest stood for hands that post
        # on to the incident's first message of its own.
        first = item["type"] in FIRSTS or (reminded and bool(data.get("first"))) or post.ping_owed
        if not self._room(scope):
            await self._digest(scope, channel)
            post.ping_owed = first
            return None
        down = is_open(view) and view.get("state") == "down"
        ping = role if role and first and down else None
        if ping is not None:
            body["content"] = f"<@&{ping}>"
        posted = await self._send(
            scope, "POST", f"/channels/{channel}/messages", guarded(body, role=ping)
        )
        post.ping_owed = False
        return str(posted["id"])

    async def run(self, sleep: Callable[[float], Awaitable[None]] = asyncio.sleep) -> None:
        while True:
            await sleep(TICK_S)
            try:
                await self.tick()
            except Exception:
                # The task is the client's only alert path: a tick that breaks must not end it.
                log.exception("an alert tick failed")

    def start(self) -> None:
        self._task = asyncio.create_task(self.run())

    async def close(self) -> None:
        if self._task is not None:
            self._task.cancel()
            self._task = None
