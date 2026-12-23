"""Clips and photos for the tournament (#951; contracts/bot.md, Footage; D22, D32 A of the step 7
plan). A picture or a clip a person posts in the `tournaments` purpose's channel goes to the
tournament's crew queue, pending; a picture a crew reaction puts on the photo wall goes there too,
approved (photo_reactions.py), so the crew has one queue. When a session's scoring starts the bot
asks for them once in that channel, with the hub's "Share a moment" link.

The message is read by REST for its attachments only, as the #photos reactions do (the Message
Content intent, D5 amended 2026-11-30): never its text, so a link in the words is not taken (the
hub takes links). Only from Discord's own file hosts (attachments.py). The tournament keeps the
item under the message id (`source_ref`): the same message twice is its 409 `footage_exists`.

The bot calls the tournament as itself (the service identity), not as the poster: a player who
shares a clip needs no right, and the crew queue is the gate (D22)."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable
from typing import Any

import httpx
from lanstage_kit import Event, ServiceIdentity, current_tenant
from lanstage_kit.access import TenantContext

from . import attachments, enabled, store
from .deps import Deps
from .discord_api import DiscordRefused
from .framework import Refused, Unreachable
from .guard import guarded

log = logging.getLogger("lanstage_bot.footage_pickup")

FLAG = "tournament.enabled"
PATH = "/internal/tournament/footage"
ASK = "footage_ask"
"""bot_posts' kind of the ask: one per session, whatever the number of its matches or
containers."""
MAX_BYTES = 200 * 1024 * 1024
"""D22's clip limit: the tournament refuses past its own setting; this keeps a larger file out
of the bot's memory."""
MEDIA = ("image/", "video/")


def media_of(message: dict[str, Any]) -> dict[str, Any] | None:
    """The message's first picture or clip."""
    found = message.get("attachments") or []
    return next((a for a in found if str(a.get("content_type") or "").startswith(MEDIA)), None)


async def channel_of(d: Deps, tenant: str) -> str | None:
    async with d.db.tenant(tenant) as conn:
        found = await conn.fetchval(
            "SELECT target_id FROM bot_purposes WHERE purpose = 'tournaments'"
        )
    return None if found is None else str(found)


class TournamentFootage:
    """The tournament's footage route for the bot (contracts/tournament.md, Footage)."""

    def __init__(self, url: str, identity: ServiceIdentity, http: httpx.AsyncClient) -> None:
        self._url, self._identity, self._http = url.rstrip("/"), identity, http

    async def add(
        self, tenant: str, fields: dict[str, str], media: dict[str, Any], data: bytes
    ) -> None:
        """Hands the file over; logs what the tournament refuses, raises Unreachable when it
        does not answer."""
        name = str(media.get("filename") or "footage")
        kind = str(media.get("content_type") or "application/octet-stream")
        try:
            response = await self._http.post(
                f"{self._url}{PATH}",
                params={"tenant_id": tenant},
                headers=self._identity.headers("tournament"),
                data=fields,
                files={"file": (name, data, kind)},
                timeout=60.0,
            )
        except httpx.HTTPError as exc:
            raise Unreachable() from exc
        if response.status_code >= 500:
            raise Unreachable()
        if response.status_code >= 300:
            code = _code(response)
            # footage_exists: the message is in the queue already, from another container or
            # the photo wall's path. no_session: no session ran in the last hours.
            log.info("message %s was not queued: %s", fields.get("source_ref"), code)


def _code(response: httpx.Response) -> str:
    try:
        return str(response.json()["error"]["code"])
    except (ValueError, KeyError, TypeError):
        return str(response.status_code)


async def hand_over(
    d: Deps, tenant: str, source: str, message: dict[str, Any], media: dict[str, Any], data: bytes
) -> None:
    """One message's file to the queue: who posted it, never what they wrote."""
    if d.footage is None:
        return
    author = str((message.get("author") or {}).get("id") or "")
    fields = {"source": source, "source_ref": str(message.get("id") or "")}
    if author:
        fields["discord_user_id"] = author
    await d.footage.add(tenant, fields, media, data)


class FootagePosts:
    """A router handler for MESSAGE_CREATE while the tournament is on (router.py)."""

    def __init__(
        self,
        d: Deps,
        context: Callable[[str], Awaitable[TenantContext | None]],
        rest: Callable[[], Any],
    ) -> None:
        self._d, self._context, self._rest = d, context, rest
        self._tasks: set[asyncio.Task[None]] = set()

    async def __call__(self, event: str, data: dict[str, Any]) -> None:
        """Runs in the gateway's receive loop: what waits on the database, Discord or the
        tournament runs as its own task."""
        tenant = current_tenant()
        author = data.get("author") or {}
        channel, message = str(data.get("channel_id") or ""), str(data.get("id") or "")
        if event != "MESSAGE_CREATE" or tenant is None or not (channel and message):
            return
        if author.get("bot") is True or data.get("webhook_id"):
            return
        task = asyncio.create_task(self._take(tenant, channel, message))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def settled(self) -> None:
        """Waits for the messages being handled (tests, and a clean stop)."""
        await asyncio.gather(*self._tasks, return_exceptions=True)

    def close(self) -> None:
        for task in self._tasks:
            task.cancel()

    async def _take(self, tenant: str, channel: str, message: str) -> None:
        try:
            await self._queue(tenant, channel, message)
        except Refused as refused:
            log.info("message %s in #tournaments was not queued: %s", message, refused.code)
        except Unreachable:
            log.warning("message %s in #tournaments reached no tournament", message)
        except Exception:
            log.exception("queueing message %s of %s failed", message, tenant)

    async def _queue(self, tenant: str, channel: str, message: str) -> None:
        ctx = await self._context(tenant)
        if ctx is None or not ctx["flags"].get(FLAG, False) or self._d.http is None:
            return
        if channel != await channel_of(self._d, tenant):
            return
        path = f"/channels/{channel}/messages/{message}"
        found = await self._rest().request("GET", path, tenant=tenant)
        media = media_of(found if isinstance(found, dict) else {})
        if media is None:
            return
        async with self._d.footage_gate:
            data = await attachments.download(self._d.http, media, max_bytes=MAX_BYTES)
            await hand_over(self._d, tenant, "discord", found, media, data)


async def on_tournament(d: Deps, event: Event) -> None:
    """The tournament's events, on the event's stream, inside its tenant."""
    if event.tenant is None or event.type != "tournament.scoring.started":
        return
    ctx = await d.tenants.by_id(event.tenant)
    if ctx is None or not enabled.serving(ctx) or not ctx["flags"].get(FLAG, False):
        return
    await ask(d, ctx, str(event.data.get("session_id") or ""))


async def ask(d: Deps, ctx: TenantContext, session: str) -> None:
    """The ask, once per session (claimed in bot_posts, as posts.py does)."""
    tenant, host = ctx["tenant_id"], ctx["primary_hostname"]
    if not session or host is None:
        return
    async with d.db.tenant(tenant) as conn:
        bound = await conn.fetchrow("SELECT application_id FROM bot_bindings")
        channel = await conn.fetchval(
            "SELECT target_id FROM bot_purposes WHERE purpose = 'tournaments'"
        )
        if bound is None or channel is None:
            return
        claimed = await conn.fetchval(
            "INSERT INTO bot_posts (kind, key, channel_id, title, updated_at)"
            " VALUES ($1, $2, $3, '', $4) ON CONFLICT DO NOTHING RETURNING key",
            ASK,
            session,
            channel,
            d.now(),
        )
        token = await store.bot_token(d.shared, d.secrets, conn, tenant, bound["application_id"])
    if claimed is None or token is None:
        return
    link = d.hosts.event_url(host, f"/tournament/footage?session={session}")
    text = (
        "The scores are being settled. Got a photo or a clip of that match? Post it here or"
        " share it on the hub."
    )
    # The hub's page as a link button: a raw address in the text reads long and breaks (#1089).
    button = {"type": 2, "style": 5, "label": "Share on the hub", "url": link}
    body = guarded({"content": text, "components": [{"type": 1, "components": [button]}]})
    try:
        response = await d.discord.as_bot(token, "POST", f"/channels/{channel}/messages", body)
    except DiscordRefused as refused:
        log.warning("the footage ask of session %s was not posted: %s", session, refused.code)
        return
    if response.status_code >= 300:
        # One ask is worth no retry: the hub asks too, while the session is scored.
        log.warning("the footage ask of session %s failed: %s", session, response.status_code)
