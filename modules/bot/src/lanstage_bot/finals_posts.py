"""The Finals posts (contracts/bot.md, Finals posts): the channel's news (a new season, started,
champions, cancelled) in the `finals` purpose's channel while the `/finals` switch is on, and the
crew's messages (finals_crew.py) in the `alerts` purpose's channel.

A write that spans our database and Discord: the read writes each post in its own transaction
(`bot_finals_posts`, beside the told key), and `send` does Discord's side afterwards, retried on
every read until it went or is dropped. A post is due while its revision is ahead of the one
sent; an edit (the champions corrected) bumps the revision, so only the newest words go. The
claim keeps a second container off a post being sent, and Discord's enforced nonce makes a post
that went just before a container died come back as the same message.

The posts carry names people typed (a season's, a team's, its players'): no link is kept and
nobody is pinged (guard.py). The channel's posts speak the event's language; the crew's stay
English, like every crew alert (speech.py)."""

from __future__ import annotations

import hashlib
import json
import logging
from datetime import datetime, timedelta
from typing import Any

from . import speech, store
from .deps import Deps
from .discord_api import DiscordRefused
from .finals_crew import still_true
from .finals_settings import command, on
from .guard import guarded, strip_foreign_links
from .texts import words

log = logging.getLogger("lanstage_bot.finals_posts")

CHANNEL, CREW = "finals", "alerts"
CLAIM = timedelta(minutes=1)
NEWS = {
    "signup_opened": "opened",
    "teams_drawn": "started",
    "champions": "champions",
    "cancelled": "cancelled",
}
TEAMS = {"three": 3, "threeqc": 3, "four": 4, "fourqc": 4, "six": 6, "eight": 8, "nine": 9}
TEAMS["twelve"] = 12
CREW_WORDS = {
    "full": "Sign-up is full: confirm the teams",
    "disputed": "Two teams reported different results in {round}, match {match}",
}


def _season(data: dict[str, Any]) -> dict[str, Any]:
    return {k: data["season"][k] for k in ("id", "name", "format")}


async def queue_news(conn: Any, key: str, kind: str, data: dict[str, Any], now: datetime) -> None:
    """In the read's transaction: the post of a piece of news, or the champions' new words when
    their post exists already (a corrected result), which then edits it."""
    post = NEWS.get(kind)
    if post is None:
        return
    body: dict[str, Any] = {"kind": post, "season": _season(data)}
    if post == "champions":
        body["team"] = {k: data["champions"][k] for k in ("name", "players")}
    await conn.execute(
        "INSERT INTO bot_finals_posts (post_key, purpose, body, due_at, created_at)"
        " VALUES ($1, $2, $3::jsonb, $4, $4) ON CONFLICT (tenant_id, post_key) DO UPDATE"
        " SET body = $3::jsonb, revision = bot_finals_posts.revision + 1, due_at = $4",
        key,
        CHANNEL,
        json.dumps(body),
        now,
    )


async def correcting(conn: Any, key: str, season: dict[str, Any], now: datetime) -> None:
    """The champions' post says the result is being corrected, until the new champions."""
    body = {"kind": "correcting", "season": {k: season[k] for k in ("id", "name", "format")}}
    await conn.execute(
        "UPDATE bot_finals_posts SET body = $2::jsonb, revision = revision + 1, due_at = $3"
        " WHERE post_key = $1",
        key,
        json.dumps(body),
        now,
    )


async def queue_crew(
    conn: Any, key: str, due: datetime, body: dict[str, Any], now: datetime
) -> None:
    await conn.execute(
        "INSERT INTO bot_finals_posts (post_key, purpose, body, due_at, created_at)"
        " VALUES ($1, $2, $3::jsonb, $4, $5) ON CONFLICT DO NOTHING",
        key,
        CREW,
        json.dumps(body),
        due,
        now,
    )


def _clean(value: Any) -> str:
    """A name people typed, with no link left in it (the guard pings nobody anyway)."""
    return " ".join(strip_foreign_links(str(value), []).split())


def text(lang: str, body: dict[str, Any]) -> str:
    kind, season = body["kind"], _clean(body["season"]["name"])
    if kind in CREW_WORDS:
        said = CREW_WORDS[kind].format(round=_clean(body.get("round")), match=body.get("match"))
        return f"**Finals · {season}** · {said}"
    say = words(lang)
    if kind == "opened":
        teams = TEAMS.get(body["season"]["format"])
        label = (
            say("finals.post.format", teams=teams) if teams else _clean(body["season"]["format"])
        )
        return say("finals.post.opened", season=season, format=label)
    if kind == "champions":
        team = body["team"]
        players = ", ".join(_clean(p) for p in team["players"])
        return say(
            "finals.post.champions", season=season, team=_clean(team["name"]), players=players
        )
    return say(f"finals.post.{kind}", season=season)


def _nonce(tenant: str, key: str, revision: int) -> str:
    """Discord's nonce is at most 25 characters; the same post's retry sends the same one."""
    return hashlib.sha256(f"{tenant}:{key}:{revision}".encode()).hexdigest()[:25]


async def _claim(d: Deps, tenant: str, tried: list[str]) -> Any:
    now = d.now()
    async with d.db.tenant(tenant) as conn:
        return await conn.fetchrow(
            "UPDATE bot_finals_posts SET claimed_until = $2 WHERE post_key = ("
            " SELECT post_key FROM bot_finals_posts WHERE revision > sent_revision"
            " AND due_at <= $1 AND (claimed_until IS NULL OR claimed_until <= $1)"
            " AND NOT (post_key = ANY($3::text[])) ORDER BY due_at, created_at LIMIT 1"
            " FOR UPDATE SKIP LOCKED) RETURNING post_key, purpose, body, revision, channel_id,"
            " message_id",
            now,
            now + CLAIM,
            tried,
        )


async def _settle(d: Deps, tenant: str, row: Any, sent: tuple[str, str] | None = None) -> None:
    """The claimed revision is done: sent (with its channel and message), or dropped."""
    channel, message = sent if sent is not None else (None, None)
    async with d.db.tenant(tenant) as conn:
        await conn.execute(
            "UPDATE bot_finals_posts SET sent_revision = GREATEST(sent_revision, $2),"
            " claimed_until = NULL, channel_id = COALESCE($3, channel_id),"
            " message_id = COALESCE($4, message_id) WHERE post_key = $1",
            row["post_key"],
            row["revision"],
            channel,
            message,
        )


async def _release(d: Deps, tenant: str, row: Any) -> None:
    """Not now (Discord busy, admin away): tried again on the next read."""
    async with d.db.tenant(tenant) as conn:
        await conn.execute(
            "UPDATE bot_finals_posts SET claimed_until = NULL WHERE post_key = $1",
            row["post_key"],
        )


async def send(d: Deps, tenant: str) -> None:
    """Every post of the event that is due, each tried once in this call."""
    ctx = await d.tenants.by_id(tenant)
    if ctx is None:
        return
    tried: list[str] = []
    while (row := await _claim(d, tenant, tried)) is not None:
        tried.append(row["post_key"])
        try:
            done = await _one(d, ctx, row)
        except Exception:
            await _release(d, tenant, row)
            raise
        if not done:
            await _release(d, tenant, row)


async def _gate(d: Deps, ctx: Any, row: Any, body: dict[str, Any], seen: Any) -> bool | None:
    """A new post: True to send it, None to wait for a later read, False to drop it."""
    if not on(ctx) or body["kind"] == "correcting":
        return False  # Finals off here, or nothing on Discord to correct
    if row["purpose"] == CHANNEL:
        return await command(d, ctx["tenant_id"])  # off: the other bot posts the news
    v = None if seen is None or seen["view"] is None else json.loads(seen["view"])
    memory = {} if seen is None else json.loads(seen["crew"])
    return still_true(body, v, memory)


async def _one(d: Deps, ctx: Any, row: Any) -> bool:
    """False when it waits for a later read; True when it is settled (sent or dropped)."""
    tenant, body = ctx["tenant_id"], json.loads(row["body"])
    async with d.db.tenant(tenant) as conn:
        bound = await conn.fetchrow("SELECT guild_id, application_id FROM bot_bindings")
        channel = await conn.fetchval(
            "SELECT target_id FROM bot_purposes WHERE purpose = $1", row["purpose"]
        )
        seen = await conn.fetchrow("SELECT view, crew FROM bot_finals_state")
        token = None
        if bound is not None:
            app_id = bound["application_id"]
            token = await store.bot_token(d.shared, d.secrets, conn, tenant, app_id)
    editing = row["message_id"] is not None
    if not editing:
        gate = await _gate(d, ctx, row, body, seen)
        if gate is None:
            return False
        if not gate:
            await _settle(d, tenant, row)
            return True
    if token is None or (not editing and channel is None):
        log.warning("the Finals post %s of %s goes nowhere", row["post_key"], tenant)
        await _settle(d, tenant, row)  # a purpose that is missing posts nowhere
        return True
    content = text(await speech.event(d, tenant) if row["purpose"] == CHANNEL else "en", body)
    post: dict[str, Any] = {"content": content[:2000]}
    if editing:
        method, path = "PATCH", f"/channels/{row['channel_id']}/messages/{row['message_id']}"
    else:
        method, path = "POST", f"/channels/{channel}/messages"
        nonce = _nonce(tenant, row["post_key"], row["revision"])
        post |= {"nonce": nonce, "enforce_nonce": True}
    try:
        response = await d.discord.as_bot(token, method, path, guarded(post))
    except DiscordRefused:
        return False
    if response.status_code == 429 or response.status_code >= 500:
        return False
    if response.status_code >= 300:
        log.warning("the Finals post %s failed: %s", row["post_key"], response.status_code)
        await _settle(d, tenant, row)  # refused for good: the channel gone, no access
        return True
    found = response.json()
    await _settle(d, tenant, row, (str(found["channel_id"]), str(found["id"])))
    return True
