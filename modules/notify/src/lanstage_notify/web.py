"""The frame of the notification pages under admin's "Event" menu: phone-first, server-rendered,
no script (docs/plans/issue-188.md D12, Q4).

Caddy serves the pages under /notify/ and strips the prefix, so routes here are `/admin/topics`,
… while every link a page writes carries `/notify`.
"""

from __future__ import annotations

import gzip
import itertools
import logging
import os
from pathlib import Path
from typing import Any

from lanstage_kit import (
    KitError,
    MissingRight,
    TenantResolver,
    check_admin_access,
    tailscale_cidrs,
    ui,
)
from lanstage_kit.rights import Session
from lanstage_kit.starlette import page_retry
from lanstage_kit.ui import esc as esc  # the pages' escaping, re-exported
from lanstage_kit.web_security import event_page_csp, new_nonce
from starlette.requests import Request
from starlette.responses import FileResponse, HTMLResponse, RedirectResponse, Response
from starlette.routing import Route

from .access import STATS_READ, TOPICS_WRITE, client_ip, tenant_ctx, tenant_of
from .deps import deps

BASE = "/notify"
TOPICS = f"{BASE}/admin/topics"
SIGN_IN = "/admin/sign-in"
_STATIC = Path(__file__).resolve().parent / "static"
# The image sets LANSTAGE_UI_CSS; elsewhere packages/ui sits beside this module's source (an
# editable install), while an installed kit has no packages/ui next to it.
UI_CSS = Path(
    os.environ.get("LANSTAGE_UI_CSS", Path(__file__).resolve().parents[4] / "packages/ui/ui.css")
)
CSS = (f"{BASE}/static/ui.css", f"{BASE}/static/notify.css")
log = logging.getLogger("lanstage.notify")
_ids = itertools.count(1).__next__
# The pages' words for a channel and a part (#782, sheet 02): what a person gets, not the key.
CHANNEL_LABELS = {"push": "Phone notification", "discord_dm": "Discord message"}
CHANNEL_TIPS = {
    "push": "Shows on the lock screen of phones and PCs that allowed this event's hub.",
    "discord_dm": "Sent by the event's Discord bot to people who chose it in their hub.",
}
PART_LABELS = {"event": "To everyone", "personal": "Personal"}
PART_TIPS = {
    "event": "Goes to everyone who switched this kind on.",
    "personal": "Only to the person it is about, such as their own food order.",
}
# Which part of the event a kind comes from, by its owner module, as the menu names them.
OWNER_NAMES = {
    "agenda": "Run of show",
    "pizza": "Food",
    "moments": "Moments",
    "games": "Games",
    "screen": "Screens",
    "admin": "Admin",
}
OWN = "Your own"


async def page_session(request: Request) -> Session:
    """The session of a page: `notify.topics.write` to change topics, `notify.stats.read` to see
    the counts; either opens the list. A missing session raises NotSignedIn, which app.py turns
    into the way to sign in."""
    ctx = await tenant_ctx(request)
    session = await deps(request).rights.session(request.headers.get("cookie"))
    request.state.notify_session = session
    if not (session.has(TOPICS_WRITE) or session.has(STATS_READ)):
        raise MissingRight(f"needs right {TOPICS_WRITE} or {STATS_READ}")
    check_admin_access(ctx, client_ip(request), tailscale_cidrs())
    request.state.notify_event = await event_of(request)
    return session


async def event_of(request: Request) -> ui.EventInfo | None:
    """The event the shell's header names (lanstage_kit.ui)."""
    resolver: TenantResolver | None = getattr(request.app.state, "tenants", None)
    if resolver is None:
        return None
    # The cookie names a draft event to its members; an open event's answer stays shared.
    return await resolver.event(request.headers.get("host"), request.headers.get("cookie"))


async def writer_session(request: Request) -> Session:
    """A page that changes topics: the write right, on an event that is not archived."""
    session = await page_session(request)
    if not session.has(TOPICS_WRITE):
        raise MissingRight(f"needs right {TOPICS_WRITE}")
    if tenant_of(request)["status"] == "archived":
        raise KitError(
            "the event is archived and its topics read-only", status=409, code="event_archived"
        )
    return session


def page(
    request: Request,
    title: str,
    body: str,
    *,
    status: int = 200,
    actions: str = "",
    description: str = "",
    plain: bool = False,
    script: bool = False,
    narrow: bool = True,
) -> HTMLResponse:
    """A notifications page in the organiser shell; the topic list carries New topic as its
    action, the other pages a way back to it. `narrow` False for a page of cards that use a
    PC's width (Notifications and Advanced, #1708); forms keep the form's width."""
    session: Session | None = getattr(request.state, "notify_session", None)
    crumb = (
        None
        if plain or request.url.path == TOPICS.removeprefix(BASE)
        else (
            TOPICS,
            "Notifications",
        )
    )
    if script:  # topics.js: save on switch, steppers and quick picks (the page works without)
        body += f'<script src="{BASE}/static/topics.js" defer></script>'
    doc = ui.shell_page(
        title,
        body,
        session=session,
        event=getattr(request.state, "notify_event", None),
        current="notify",
        css=CSS,
        crumb=crumb,
        actions=actions,
        description_html=ui.esc(description),
        narrow=narrow,
        plain=plain,
    )
    response = HTMLResponse(doc, status_code=status)
    host = request.url.hostname or "localhost"
    response.headers["Content-Security-Policy"] = event_page_csp(new_nonce(), host, page="admin")
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


def redirect(path: str) -> RedirectResponse:
    return RedirectResponse(f"{TOPICS}{path}", status_code=303)


def notice(message: str, kind: str = "ok") -> str:
    """A notice in the module's words: `ok` or `error`."""
    return ui.notice("down" if kind == "error" else "ok", message)


async def error_page(request: Request, exc: KitError) -> Response:
    """A refusal said in words, with the way on (lanstage_kit.ui); a missing right goes to the
    log, never to the page (UX audit B3)."""
    if isinstance(exc, MissingRight):
        log.info("page %s refused: %s", request.url.path, exc.message)
        session = getattr(request.state, "notify_session", None)
        if session is not None and not session.rights:  # admin's "No role yet" says what to do
            return RedirectResponse(SIGN_IN, status_code=303)
    if exc.code == "version_conflict":
        exc = KitError(
            "Someone changed this topic meanwhile. Open it again to see it as it is now.",
            status=exc.status,
            code=exc.code,
        )
    event = getattr(request.state, "notify_event", None) or await event_of(request)
    request.state.notify_event = event
    title, view = ui.error_view(
        exc,
        session=getattr(request.state, "notify_session", None),
        page="Notifications",
        event=event.name if event else None,
        retry=page_retry(request, BASE),
        back=(TOPICS, "Back to Notifications"),
    )
    return page(request, title, view, status=exc.status, plain=True)


def field(label: str, control: str, hint: str = "") -> str:
    hint_html = f'<span class="lanstage-field__hint">{esc(hint)}</span>' if hint else ""
    return (
        f'<label class="lanstage-field"><span class="lanstage-field__label">{esc(label)}</span>'
        f"{control}{hint_html}</label>"
    )


def switch(name: str, label: str, on: bool, tip: str, *, value: str = "on") -> str:
    """An on/off switch in words, with the tooltip that says what it does (packages/ui)."""
    fid = f"lanstage-sw-{_ids()}"
    checked = " checked" if on else ""
    return (
        f'<div class="lanstage-field lanstage-field--check lanstage-notify-switch">'
        f'<input class=lanstage-switch type=checkbox role=switch id="{fid}" name={name} '
        f'value="{esc(value)}"{checked}><label for="{fid}">{esc(label)}</label>'
        f" {ui.info_tip(tip)}</div>"
    )


def check(name: str, label: str, on: bool, *, disabled: bool = False, hint: str = "") -> str:
    attrs = (" checked" if on else "") + (" disabled" if disabled else "")
    hint_html = f' <span class="lanstage-field__hint">{esc(hint)}</span>' if hint else ""
    return (
        f'<label class="lanstage-field lanstage-field--check"><input class=lanstage-check'
        f" type=checkbox name={name}{attrs}> {esc(label)}{hint_html}</label>"
    )


def text_input(name: str, value: Any = "", kind: str = "text", **attrs: Any) -> str:
    extra = "".join(
        f" {k.rstrip('_')}" if v is True else f' {k.rstrip("_")}="{esc(v)}"'
        for k, v in attrs.items()
        if v is not None and v is not False
    )
    return f'<input class="lanstage-input" type={kind} name={name} value="{esc(value)}"{extra}>'


def select(name: str, options: list[tuple[str, str]], selected: str | None) -> str:
    opts = "".join(
        f'<option value="{esc(v)}"{" selected" if v == selected else ""}>{esc(label)}</option>'
        for v, label in options
    )
    return f'<select class="lanstage-input" name={name}>{opts}</select>'


def hidden(values: dict[str, Any]) -> str:
    return "".join(
        f'<input type=hidden name="{esc(k)}" value="{esc(v)}">' for k, v in values.items()
    )


def button(label: str, kind: str = "primary") -> str:
    return f'<button class="lanstage-button lanstage-button--{kind}">{esc(label)}</button>'


async def static_file(request: Request) -> Response:
    name = request.path_params["name"]
    path = UI_CSS if name == "ui.css" else _STATIC / name
    media = _STATIC_TYPES.get(name)
    if media is None or not path.is_file():
        raise KitError("not found", status=404, code="not_found")
    headers = {
        "Cache-Control": "public, max-age=300",
        "X-Content-Type-Options": "nosniff",
        "Vary": "Accept-Encoding",
    }
    if "gzip" not in request.headers.get("accept-encoding", ""):
        return FileResponse(path, media_type=media, headers=headers)
    # Caddy passes bytes on as they come: gzipped here, ui.css is a fifth of its size, which
    # keeps a hub page's first visit within 150 KB (O1 of the App track's plan).
    headers["Content-Encoding"] = "gzip"
    return Response(_gzipped(path), media_type=media, headers=headers)


def _gzipped(path: Path) -> bytes:
    stamp = path.stat().st_mtime_ns
    cached = _GZIPPED.get(path)
    if cached is None or cached[0] != stamp:
        cached = (stamp, gzip.compress(path.read_bytes(), 9))
        _GZIPPED[path] = cached
    return cached[1]


_GZIPPED: dict[Path, tuple[int, bytes]] = {}


_STATIC_TYPES = {
    "ui.css": "text/css",
    "notify.css": "text/css",
    "check-in.js": "text/javascript",
    "topics.js": "text/javascript",
    "schedule.css": "text/css",
    "live.js": "text/javascript",
    "now.css": "text/css",
    "news.css": "text/css",
    "alerts.css": "text/css",
    "alerts.js": "text/javascript",
    "bell.js": "text/javascript",
    "app.js": "text/javascript",
    "app.css": "text/css",
    "privacy.js": "text/javascript",
    "language.css": "text/css",
    "privacy.css": "text/css",
}


async def worker(request: Request) -> Response:
    """The hostname's one service worker (D22 A), for scope `/`: it holds no event's data, so it
    answers on every hostname, as admin's organiser pages register it on all of them."""
    headers = {
        "Cache-Control": "no-cache",
        "Service-Worker-Allowed": "/",
        "X-Content-Type-Options": "nosniff",
    }
    return FileResponse(_STATIC / "sw.js", media_type="text/javascript", headers=headers)


ROUTES = [Route("/static/{name}", static_file, methods=["GET"])]
WORKER_ROUTES = [Route("/sw.js", worker, methods=["GET"])]
