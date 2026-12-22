"""A crew reaction in #photos (#912; contracts/bot.md, The event's commands, U13): any emoji by
someone with `screen.photos.write` on a message with a picture sends it to the photo wall as
"Send to the screen" does, as that person through the acting token, and the bot marks it ✅. When
the last crew reaction on it goes, it comes off, as the person whose reaction that was; also when
a moderator clears the message's reactions, all or one emoji's (#928), as the crew member who
reacted last among those cleared, else the one before. A clear of the ✅ alone that leaves a crew
reaction puts the bot's ✅ back.

Only the `photos` purpose's channel, only a person (never a bot, so never the bot's own ✅).
Anyone else's reaction does nothing and gets no answer: a refusal is logged with its reason,
never posted. The picture is read by REST, which gives a message's attachments only to an
application with the Message Content intent on in its portal (D5 amended 2026-11-30): this is its
one use. Only the attachments are read, never the text, and nothing of the message is logged or
kept but its id; without the intent the message reads back bare and the Apps menu remains.

Who holds a picture on the wall waits in Valkey (`photos.CREW`): [user, emoji] per crew reaction,
so a second emoji of one person or a second crew member keeps it there. A second person's send is
Screen's 409 `photo_exists`, which also proves they hold the right. The router hands one
message's reactions over one at a time, in the order they came (router.py, `_in_order`), in the
one container that holds the application's lease (pool.py).

While the tournament is on, a picture a crew reaction puts on the wall also goes to its crew
queue as approved footage (#951, D32 A; footage_pickup.py), with its poster as the sender."""

from __future__ import annotations

import logging
import secrets
import time
from collections.abc import Awaitable, Callable
from typing import Any

from lanstage_kit import current_tenant
from lanstage_kit.access import TenantContext

from . import attachments, footage_pickup
from .deps import Deps
from .directory import FRESH_S
from .framework import NeedsSignIn, NoRight, Refused, Unreachable
from .notes import Notes
from .photos import CREW, KEEP_S, MARK, PHOTOS, mark, picture_of, upload

log = logging.getLogger("lanstage_bot.photo_reactions")

ADDED = "MESSAGE_REACTION_ADD"
CLEARED = frozenset({"MESSAGE_REACTION_REMOVE_ALL", "MESSAGE_REACTION_REMOVE_EMOJI"})
"""A moderator's clear names no user; Discord takes every reaction it clears, the bot's ✅ too."""
# Screen has no read behind `screen.photos.write`, so the right is proved by taking down a photo
# that cannot exist: a holder gets 404 `not_found`, anyone else 403 or no token at all.
NO_PHOTO = f"{PHOTOS}/00000000-0000-0000-0000-000000000000"


async def photos_channel(d: Deps, tenant: str) -> str | None:
    async with d.db.tenant(tenant) as conn:
        found = await conn.fetchval("SELECT target_id FROM bot_purposes WHERE purpose = 'photos'")
    return None if found is None else str(found)


class PhotoReactions:
    def __init__(
        self,
        d: Deps,
        context: Callable[[str], Awaitable[TenantContext | None]],
        rest: Callable[[], Any],
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._d = d
        self._context = context
        self._rest = rest
        self._clock = clock
        self._channels: dict[str, tuple[float, str | None]] = {}

    async def _photos_channel(self, tenant: str) -> str | None:
        """Kept for `FRESH_S`, as the routes and flags are: every reaction in every channel of a
        bound guild asks, so a busy chat would otherwise cost a tenant query per reaction."""
        hit = self._channels.get(tenant)
        if hit is not None and self._clock() - hit[0] < FRESH_S:
            return hit[1]
        found = await photos_channel(self._d, tenant)
        self._channels[tenant] = (self._clock(), found)
        return found

    async def __call__(self, event: str, data: dict[str, Any]) -> None:
        """A router handler: runs inside the event's tenant, as its own task."""
        tenant = current_tenant()
        user, channel = str(data.get("user_id") or ""), str(data.get("channel_id") or "")
        message = str(data.get("message_id") or "")
        person = ((data.get("member") or {}).get("user") or {}).get("bot") is not True
        cleared = event in CLEARED
        if tenant is None or not (channel and message and (cleared or (user and person))):
            return
        if channel != await self._photos_channel(tenant):
            return
        ctx = await self._context(tenant)
        if ctx is None:
            return
        emoji = data.get("emoji") or {}
        name = str(emoji.get("id") or emoji.get("name") or "")
        if event == ADDED:
            await self._added(ctx, channel, message, [user, name])
        elif cleared:
            every = event == "MESSAGE_REACTION_REMOVE_ALL"
            await self._removed(ctx, message, None, None if every else name)
        else:
            await self._removed(ctx, message, user, name)

    async def _act(self, ctx: TenantContext, user: str, method: str, path: str, body: Any) -> Any:
        if self._d.acting is None:
            raise Unreachable()
        return await self._d.acting.call(
            tenant=ctx["tenant_id"],
            host=ctx["primary_hostname"],
            discord_user_id=user,
            module="screen",
            method=method,
            path=path,
            json=body,
            # No interaction to key it by: one key per call, kept by its own retry (acting.py).
            idempotency_key=f"reaction-{secrets.token_hex(12)}",
        )

    async def _prove_right(self, ctx: TenantContext, user: str) -> None:
        """Before the bot reads or downloads anything of the message (contracts/bot.md): a person
        without the right, or without an account, costs one refused call and no picture."""
        try:
            await self._act(ctx, user, "DELETE", NO_PHOTO, None)
        except Refused as refused:
            if refused.code != "not_found":
                raise

    async def _send(self, ctx: TenantContext, channel: str, message: str, user: str) -> Any:
        """The new photo's answer; raises as `act` does, or Refused("no_picture")."""
        await self._prove_right(ctx, user)
        path = f"/channels/{channel}/messages/{message}"
        found = await self._rest().request("GET", path, tenant=ctx["tenant_id"])
        picture = picture_of(found if isinstance(found, dict) else {})
        if picture is None or self._d.http is None:
            raise Refused("no_picture")
        data = await attachments.download(self._d.http, picture)
        # Never the text: the Message Content intent is read for the picture alone.
        form = upload({"id": message, "timestamp": found.get("timestamp")}, picture, data, "")
        photo = await self._act(ctx, user, "POST", PHOTOS, form)
        if ctx["flags"].get(footage_pickup.FLAG, False):
            await _footage(self._d, ctx["tenant_id"], found, picture, data)
        return photo

    async def _added(
        self, ctx: TenantContext, channel: str, message: str, reaction: list[str]
    ) -> None:
        notes = Notes(self._d.keys, ctx["tenant_id"])
        held = await notes.get(CREW, message) or {"photo": None, "channel": channel, "crew": []}
        if reaction in held["crew"]:
            return
        if not any(u == reaction[0] for u, _ in held["crew"]):
            try:
                photo = await self._send(ctx, channel, message, reaction[0]) or {}
                held["photo"] = photo.get("id")
            except Refused as refused:
                if refused.code != "photo_exists":
                    return _refused(message, refused.code)
                # Read again, never the hold read before the send: the menu's Remove runs outside
                # the reactions' order and may have taken the picture off meanwhile.
                held["photo"] = await notes.get("photo", message)
            except NoRight:
                return _refused(message, "no_right")
            except NeedsSignIn:
                return _refused(message, "not_signed_in")
            except Unreachable:
                log.warning("a crew reaction on message %s reached no photo wall", message)
                return
            if not held["photo"]:  # on the wall, but not through this bot: nothing to hold
                return
        held["crew"].append(reaction)
        await notes.put("photo", message, held["photo"], KEEP_S)
        await notes.put(CREW, message, held, KEEP_S)
        if len(held["crew"]) == 1:
            await mark(self._rest(), ctx["tenant_id"], channel, message, on=True)

    async def _removed(
        self, ctx: TenantContext, message: str, user: str | None, emoji: str | None
    ) -> None:
        """The crew reactions that went: one person's emoji, or a clear's (`user` None), of one
        emoji or of all (`emoji` None)."""
        notes = Notes(self._d.keys, ctx["tenant_id"])
        held = await notes.get(CREW, message)
        crew = [] if not held else held["crew"]
        gone = [[u, e] for u, e in crew if user in (None, u) and emoji in (None, e)]
        if not held:
            return
        held["crew"] = [r for r in crew if r not in gone]
        if held["crew"]:
            if gone:
                await notes.put(CREW, message, held, KEEP_S)
            if user is None and emoji == MARK:
                # Discord took the bot's ✅ with the clear, but the crew still holds the picture.
                await mark(self._rest(), ctx["tenant_id"], str(held["channel"]), message, on=True)
            return
        if not gone:
            return
        why = await self._take_off(ctx, held["photo"], [u for u, _ in reversed(gone)])
        if why is not None:
            return await _kept(notes, message, held, why)
        await notes.drop("photo", message)
        await notes.drop(CREW, message)
        await mark(self._rest(), ctx["tenant_id"], str(held["channel"]), message)

    async def _take_off(self, ctx: TenantContext, photo: str, users: list[str]) -> str | None:
        """The photo off the wall as the crew member whose reaction went last, else the one
        before (a clear takes several, and one may have lost the right since); None once it is
        off, else why it stayed."""
        why = "no_crew"
        for user in dict.fromkeys(users):
            try:
                await self._act(ctx, user, "DELETE", f"{PHOTOS}/{photo}", None)
                return None
            except Refused as refused:
                if refused.code == "not_found":  # removed in Screen studio: the same outcome
                    return None
                why = refused.code
            except (NoRight, NeedsSignIn) as exc:
                why = type(exc).__name__
            except Unreachable:
                return "Unreachable"
        return why


async def _footage(
    d: Deps, tenant: str, message: dict[str, Any], picture: dict[str, Any], data: bytes
) -> None:
    """The picture is the tournament's approved footage too (D32 A): best effort, the wall
    has it whatever the tournament says."""
    try:
        await footage_pickup.hand_over(d, tenant, "photos", message, picture, data)
    except Unreachable:
        log.warning("the picture of message %s reached the wall but no tournament", message["id"])


def _refused(message: str, why: str) -> None:
    log.info("a reaction on message %s in #photos sent nothing: %s", message, why)


async def _kept(notes: Notes, message: str, held: dict[str, Any], why: str) -> None:
    """The last crew reaction went but the photo stayed: the next crew reaction holds it again,
    and "Remove from the screen" still takes it off."""
    log.warning("the photo of message %s stayed on the wall: %s", message, why)
    await notes.put(CREW, message, held, KEEP_S)
