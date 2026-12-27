""" "Send to the screen" and "Remove from the screen" (U12, U13, D15 of the step 6 plan; mockup 09):
a message's menu for the crew with the photos right, through Screen's photo API as the person.
Nothing reaches the wall by itself. The message id is the photo's `source_ref`, so the same
picture twice is Screen's 409 `photo_exists`; the photo's id waits in `Context.notes` for the
remove. No name goes with it until the bot can tell a Discord account's platform name (link 2b,
docs/plans/issue-122.md): never a Discord name (D15, D9). A crew reaction in #photos sends the
same way (photo_reactions.py, #912); its hold and the bot's ✅ end with any remove."""

from __future__ import annotations

import logging
import re
from typing import Any
from urllib.parse import quote

from .attachments import is_picture
from .components import Component
from .framework import Button, Command, Context, Refused, Reply, Unreachable, Upload
from .guard import strip_foreign_links
from .texts import both

log = logging.getLogger("lanstage_bot.photos")

PHOTOS = "/api/screen/photos"
CREW = "photo_crew"
"""The note of a picture a crew reaction put on the wall: its photo, channel and the crew's
[user, emoji] reactions (photo_reactions.py)."""
MARK = "✅"
KEEP_S = 30 * 24 * 3600
"""Longer than any event: after it, the crew removes the photo in Screen studio."""
_MARKUP = re.compile(r"<(?:@[!&]?|#)\d+>|<a?:\w+:\d+>")
"""Discord's mentions and custom emoji, which a screen would show as raw ids."""

ERRORS = {
    code: both(f"photos.error.{code}")
    for code in ("photo_exists", "file_too_large", "media_unsupported")
}
RIGHTS = {"screen.photos.write": both("right.screen.photos.write")}


def say(c: Context, key: str, **values: Any) -> str:
    return c.say(f"photos.{key}", **values)


def caption(c: Context, content: str) -> str:
    """The message's words for the screen: no raw mention ids, no link off the event's hosts."""
    plain = strip_foreign_links(_MARKUP.sub("", content), c.hosts)
    return " ".join(plain.split())[:200]


def picture_of(message: dict[str, Any]) -> dict[str, Any] | None:
    return next((a for a in message.get("attachments") or [] if is_picture(a)), None)


def upload(message: dict[str, Any], picture: dict[str, Any], data: bytes, words: str) -> Upload:
    """The photo's form: the message id as `source_ref`, its time, the words when there are any."""
    fields = {"posted_at": str(message.get("timestamp") or ""), "source_ref": str(message["id"])}
    if words:
        fields["caption"] = words
    return Upload(
        fields,
        data,
        str(picture.get("filename") or "photo"),
        str(picture.get("content_type") or "application/octet-stream"),
    )


async def mark(rest: Any, tenant: str, channel: str, message: str, on: bool = False) -> None:
    """The bot's own ✅ on the message, or off it; Discord refusing is only logged."""
    path = f"/channels/{channel}/messages/{message}/reactions/{quote(MARK)}/@me"
    try:
        await rest.request("PUT" if on else "DELETE", path, tenant=tenant)
    except Exception:
        log.warning("the photo wall's mark on message %s failed", message, exc_info=True)


async def send(c: Context) -> Reply:
    message = c.target or {}
    picture = picture_of(message)
    if picture is None or c.download is None or not message.get("id"):
        return Reply(say(c, "no_picture"))
    data = await c.download(picture)
    words = caption(c, str(message.get("content") or ""))
    when = message.get("timestamp") or c.now().isoformat()
    form = upload({**message, "timestamp": when}, picture, data, words)
    fields = form.fields
    photo = await c.act("screen", "POST", PHOTOS, form) or {}
    if c.notes is not None and photo.get("id"):
        await c.notes.put("photo", fields["source_ref"], photo["id"], KEEP_S)
    said = say(c, "on_wall", caption=words) if words else say(c, "on_wall_bare")
    remove = Button(say(c, "remove"), step="remove", args=fields["source_ref"], style="danger")
    return Reply(said, buttons=[remove])


async def _remove(c: Context, message_id: str) -> Reply:
    photo_id = None if c.notes is None else await c.notes.get("photo", message_id)
    if not photo_id:
        return Reply(say(c, "not_on_wall"))
    try:
        await c.act("screen", "DELETE", f"{PHOTOS}/{photo_id}", None)
    except Refused as refused:
        if refused.code != "not_found":  # removed in Screen studio already: the same outcome
            raise
    if c.notes is not None:
        await c.notes.drop("photo", message_id)
        held = await c.notes.take(CREW, message_id)
        if held and c.unmark is not None:
            await c.unmark(str(held["channel"]), message_id)
    return Reply(say(c, "removed"))


async def remove(c: Context) -> Reply:
    message_id = str((c.target or {}).get("id") or "")
    if not message_id:
        raise Unreachable()
    return await _remove(c, message_id)


async def on_component(c: Context, component: Component, values: dict[str, str]) -> Reply:
    return await _remove(c, component.args)


SEND = Command(
    name="Send to the screen",
    flag="screen.photos",
    description={},
    names=both("command.screen-send.name"),
    run=send,
    menu=True,
    key="screen-send",
    on_component=on_component,
    right_names=RIGHTS,
    errors=ERRORS,
)
REMOVE = Command(
    name="Remove from the screen",
    flag="screen.photos",
    description={},
    names=both("command.screen-remove.name"),
    run=remove,
    menu=True,
    key="screen-remove",
    right_names=RIGHTS,
    errors=ERRORS,
)
