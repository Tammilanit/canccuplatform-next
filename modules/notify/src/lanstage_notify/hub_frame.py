"""The hub's one menu on Notify's attendee pages (#1555): the front door, Play, check-in's done
page and privacy. The kit draws it (lanstage_kit.ui_hub, from packages/ui's hub-bar.json); this
only reads who is signed in and the event's flags for it."""

from __future__ import annotations

import gzip
import os
from pathlib import Path
from typing import Literal
from urllib.parse import quote

from lanstage_kit import AdminUnavailable, ui
from lanstage_kit.rights import Session
from lanstage_kit.ui import esc
from lanstage_kit.web_security import event_page_csp, new_nonce
from starlette.requests import Request
from starlette.responses import Response

from .access import session_of, tenant_of
from .language import lang, say

GZIP_FROM = 1400  # bytes: below one packet, compressing saves nothing on the wire (O1)

SIGN_IN = "/admin/sign-in"
# As web.UI_CSS: the image copies the file and names it; elsewhere packages/ui sits beside this
# module's source (an editable install), while an installed kit has no packages/ui next to it.
HUB_BAR = Path(
    os.environ.get(
        "LANSTAGE_HUB_BAR", Path(__file__).resolve().parents[4] / "packages/ui/src/hub-bar.json"
    )
)


async def viewer(request: Request) -> Session | None:
    """A public page outlives admin: with admin down the visitor reads it as a guest."""
    try:
        return await session_of(request)
    except AdminUnavailable:
        return None


def hub_bar(
    request: Request,
    *,
    current: str | None,
    back: str,
    session: Session | None,
    event: ui.EventInfo | None,
    states: dict[str, str] | None = None,
) -> str:
    """The menu for this page, in its language (language.speak): `current` its entry, `back` its
    path as the browser has it, where Sign in comes back to; `states` Now's words beside More's
    entries."""
    return ui.hub_bar(
        event_name=event.name if event is not None else None,
        current=current,
        flags=tenant_of(request)["flags"],
        viewer=session,
        sign_in=f"{SIGN_IN}?next={quote(back, safe='')}",
        spec=ui.hub_spec(HUB_BAR),
        texts=ui.hub_texts(HUB_BAR),
        lang=lang(),
        states=states,
    )


def more_word() -> str:
    """More, as the menu says it in the page's language: the way back of a page under More."""
    return ui.hub_texts(HUB_BAR).words(lang())("hub.more")


OFFLINE = "x-lanstage-offline"
"""The header that lets the hostname's worker keep a copy of the page for offline use (static/sw.js,
D19 A, E1 A): `keep` only on Now, the schedule and the news as their reader may see them. A page
that tells the visitor the event is closed to them (the info-page mode) says `closed`: the worker
keeps it in place of the reader's own page, so the shortcut says so offline too (E14 A, #1582); it
names nobody. Any other answer goes without it, and the worker then drops its copy."""
Offline = Literal["keep", "closed"]
Frame = Literal["menu", "closed", "bare"]
"""What frames a hub page: the menu; none, as the info-page mode keeps the visitor out (OFFLINE
`closed`); or none, as anything else does (a draft to a guest)."""


def offline_words() -> str:
    """The words the worker marks a kept page with offline (sw.js, marked), in the page's
    language (#1601): the worker has no catalog of its own."""
    title, line = esc(say("offline.title", time="{time}")), esc(say("offline.line"))
    return f'<template data-lanstage-offline data-title="{title}" data-line="{line}"></template>'


def with_offline_words(html: str) -> str:
    return html.replace("</body>", offline_words() + "</body>", 1)


def respond(
    request: Request, html: str, status: int, tag: str | None, *, offline: Offline | None = None
) -> Response:
    """The page, or 304 when the browser holds this very answer; gzipped when it may be.
    `offline`: what the worker may keep of it (OFFLINE)."""
    headers = {
        # The person's own stars and what runs now: revalidated each time, never shared.
        "cache-control": "private, no-cache",
        "vary": "cookie, accept-encoding",
    }
    if offline is not None:
        headers[OFFLINE] = offline
        html = with_offline_words(html)
    if tag is not None:
        headers["etag"] = tag
        if request.headers.get("if-none-match") == tag:
            return Response(status_code=304, headers=headers)
    body = html.encode()
    if len(body) >= GZIP_FROM and "gzip" in request.headers.get("accept-encoding", ""):
        body = gzip.compress(body, 6)
        headers["content-encoding"] = "gzip"
    host = (request.url.hostname or "").lower()
    headers["content-security-policy"] = event_page_csp(new_nonce(), host, page="sign_in")
    return Response(body, status_code=status, media_type="text/html", headers=headers)
