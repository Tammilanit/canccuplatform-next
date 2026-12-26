"""The announcement post (L3 to L5 of the step 6 plan; mockup 08; contracts/bot.md, Posts): one
message per announcement sent with the Discord channel, in the guild's `announcements` channel,
edited on `moments.announcement.changed` and marked withdrawn on `.withdrawn`. It says "From the
crew", never who (L5). It carries the crew's words, so it goes through the guard: it pings nobody
but, for an urgent one, the role the event picked (`announce_role`, none by default; never
@everyone, whose id is the guild's), and keeps no link off the event's hosts.

Every container reads every event: the post's row is claimed first, so exactly one posts. A post
Discord refuses for good (the channel gone, no access) is dropped and logged; one that failed
for a while is released and raised, so the bus runs it again."""

from __future__ import annotations

import logging
import re
from typing import Any

import httpx
from lanstage_kit import Event
from lanstage_kit.access import TenantContext

from . import colors, enabled, speech, store
from .clock import hhmm
from .deps import Deps
from .discord_api import DiscordRefused
from .guard import guarded, strip_foreign_links
from .texts import words

log = logging.getLogger("lanstage_bot.posts")

KIND = "announcement"
SNOWFLAKE = re.compile(r"^[0-9]{17,20}$")


class PostFailed(Exception):
    """Discord did not take the post now; the bus runs the event again."""


def _hosts(ctx: TenantContext) -> list[str]:
    host = ctx["primary_hostname"]
    return [] if host is None else [host]


def body(
    ctx: TenantContext, title: str, text: str, footer: str, color: int | None, role: str | None
) -> dict[str, Any]:
    hosts = _hosts(ctx)
    embed: dict[str, Any] = {
        "title": strip_foreign_links(title, hosts)[:256],
        "description": strip_foreign_links(text, hosts),
        "footer": {"text": footer},
    }
    if color is not None:
        embed["color"] = color
    content = "" if role is None else f"<@&{role}>"
    return guarded({"content": content, "embeds": [embed]}, role=role)


async def _role(d: Deps, guild_id: str, urgent: bool) -> str | None:
    if not urgent or d.settings is None:
        return None
    await d.settings.ensure()
    role = str(d.settings.get("announce_role") or "").strip()
    if not SNOWFLAKE.match(role) or role == guild_id:
        return None
    return role


async def _color(d: Deps, ctx: TenantContext) -> int | None:
    look = None if d.look is None else await d.look.of(ctx)
    return None if look is None else look.color


async def _send(d: Deps, token: str, method: str, path: str, json: Any) -> httpx.Response:
    """Discord's answer; PostFailed when it may take it later."""
    try:
        response = await d.discord.as_bot(token, method, path, json)
    except DiscordRefused as refused:
        raise PostFailed(refused.code) from refused
    if response.status_code == 429 or response.status_code >= 500:
        raise PostFailed(str(response.status_code))
    return response


async def sent(d: Deps, ctx: TenantContext, data: dict[str, Any]) -> None:
    if not (data.get("channels") or {}).get("discord"):
        return
    tenant, key = ctx["tenant_id"], str(data.get("id") or "")
    async with d.db.tenant(tenant) as conn:
        bound = await conn.fetchrow("SELECT guild_id, application_id FROM bot_bindings")
        channel = await conn.fetchval(
            "SELECT target_id FROM bot_purposes WHERE purpose = 'announcements'"
        )
        if bound is None or channel is None or not key:
            return  # a purpose that is missing posts nowhere
        claimed = await conn.fetchval(
            "INSERT INTO bot_posts (kind, key, channel_id, title, updated_at)"
            " VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING key",
            KIND,
            key,
            channel,
            str(data.get("title") or ""),
            d.now(),
        )
        token = await store.bot_token(d.shared, d.secrets, conn, tenant, bound["application_id"])
    if claimed is None:
        return
    try:
        message_id = await _post(d, ctx, bound["guild_id"], channel, token, data)
    except Exception:
        await _release(d, tenant, key)  # not posted: the bus's next delivery posts it
        raise
    if message_id is None:
        return  # dropped and logged; the claim stays, so no later delivery posts it again
    async with d.db.tenant(tenant) as conn:
        await conn.execute(
            "UPDATE bot_posts SET message_id = $1 WHERE kind = $2 AND key = $3",
            message_id,
            KIND,
            key,
        )


async def _post(
    d: Deps, ctx: TenantContext, guild_id: str, channel: str, token: str | None, data: Any
) -> str | None:
    """The new message's id; None when Discord refuses it for good (the channel is gone, or the
    bot may not post there) or the event's token does not open."""
    if token is None:
        log.warning(
            "announcement %s is not posted: the event's bot token does not open", data.get("id")
        )
        return None
    say = words(await speech.event(d, ctx["tenant_id"]))
    expires = hhmm(data.get("expires_at"), ctx["time_zone"], say.lang)
    on_screens = (data.get("channels") or {}).get("screen") and expires
    crew = say("post.from_crew")
    footer = say("post.on_screens", crew=crew, time=expires) if on_screens else crew
    role = await _role(d, guild_id, data.get("level") == "urgent")
    title, text = str(data.get("title") or ""), str(data.get("body") or "")
    color = colors.level(data.get("level"), await _color(d, ctx))
    post = body(ctx, title, text, footer, color, role)
    response = await _send(d, token, "POST", f"/channels/{channel}/messages", post)
    if response.status_code >= 300:
        log.warning("posting announcement %s failed: %s", data.get("id"), response.status_code)
        return None
    return str(response.json()["id"])


async def _release(d: Deps, tenant: str, key: str) -> None:
    async with d.db.tenant(tenant) as conn:
        await conn.execute("DELETE FROM bot_posts WHERE kind = $1 AND key = $2", KIND, key)


async def _edit(d: Deps, ctx: TenantContext, key: str, post: Any, title: str | None) -> None:
    tenant = ctx["tenant_id"]
    async with d.db.tenant(tenant) as conn:
        row = await conn.fetchrow(
            "SELECT channel_id, message_id FROM bot_posts WHERE kind = $1 AND key = $2",
            KIND,
            key,
        )
        app_id = await conn.fetchval("SELECT application_id FROM bot_bindings")
        if row is None or row["message_id"] is None or app_id is None:
            return  # never posted, or still on its way: the poster's container edits after it
        token = await store.bot_token(d.shared, d.secrets, conn, tenant, app_id)
        if title is not None:
            await conn.execute(
                "UPDATE bot_posts SET title = $1, updated_at = $2 WHERE kind = $3 AND key = $4",
                title,
                d.now(),
                KIND,
                key,
            )
    if token is None:
        return
    path = f"/channels/{row['channel_id']}/messages/{row['message_id']}"
    response = await _send(d, token, "PATCH", path, post)
    if response.status_code >= 300:
        log.warning("editing the post of announcement %s failed: %s", key, response.status_code)


async def changed(d: Deps, ctx: TenantContext, data: dict[str, Any], at: str) -> None:
    title = str(data.get("title") or "")
    say = words(await speech.event(d, ctx["tenant_id"]))
    footer = say("post.updated", time=hhmm(at, ctx["time_zone"], say.lang))
    color = colors.level(data.get("level"), await _color(d, ctx))
    post = body(ctx, title, str(data.get("body") or ""), footer, color, None)
    await _edit(d, ctx, str(data.get("id") or ""), post, title)


async def withdrawn(d: Deps, ctx: TenantContext, data: dict[str, Any], at: str) -> None:
    key = str(data.get("id") or "")
    async with d.db.tenant(ctx["tenant_id"]) as conn:
        title = await conn.fetchval(
            "SELECT title FROM bot_posts WHERE kind = $1 AND key = $2", KIND, key
        )
    if title is None:
        return
    say = words(await speech.event(d, ctx["tenant_id"]))
    said = say("post.withdrawn", time=hhmm(at, ctx["time_zone"], say.lang))
    why = str(data.get("why") or "")
    if data.get("reason") != "withdrawn" and why:
        said = f"{said} {why}"
    # Grey, with the old title dimmed (Discord's subtext) under the word: the channel shows at a
    # glance that it no longer holds (D4).
    dimmed = " ".join(title.split())
    heading, crew = say("post.withdrawn_title"), say("post.from_crew")
    post = body(ctx, heading, f"-# {dimmed}\n{said}", crew, colors.GREY, None)
    await _edit(d, ctx, key, post, None)


async def on_moments(d: Deps, event: Event) -> None:
    """Moments' announcement events, on the event's stream, inside its tenant."""
    if event.tenant is None or not event.type.startswith("moments.announcement."):
        return
    ctx = await d.tenants.by_id(event.tenant)
    if ctx is None or not enabled.serving(ctx):
        return
    if event.type == "moments.announcement.sent":
        await sent(d, ctx, event.data)
    elif event.type == "moments.announcement.changed":
        await changed(d, ctx, event.data, event.time)
    elif event.type == "moments.announcement.withdrawn":
        await withdrawn(d, ctx, event.data, event.time)
