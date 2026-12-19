"""The help page "How do I get a bucket?" (#949, the product owner's addition of 2026-12-08): the
text is docs/operations/event-bucket.md, copied into admin's image, so the docs and the page
never differ and an organiser reads it without the repo.

The converter knows only what that file uses: headings, paragraphs, numbered and bulleted lists,
**bold** and `code`. Everything is escaped first, so the file cannot put markup on the page.
"""

from __future__ import annotations

import os
import re
from pathlib import Path

from lanstage_kit.ui import esc
from starlette.requests import Request
from starlette.responses import Response
from starlette.routing import Route

from .auth_routes import Need
from .pages import BASE, page

# The image sets LANSTAGE_EVENT_BUCKET_HELP; elsewhere the docs sit beside this module's source.
DOC = Path(
    os.environ.get(
        "LANSTAGE_EVENT_BUCKET_HELP",
        Path(__file__).resolve().parents[4] / "docs/operations/event-bucket.md",
    )
)
_INLINE = (
    (re.compile(r"`([^`]+)`"), r"<code>\1</code>"),
    (re.compile(r"\*\*([^*]+)\*\*"), r"<strong>\1</strong>"),
)


def _inline(text: str) -> str:
    out = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    out = out.replace('"', "&quot;").replace("'", "&#x27;")
    for pattern, html in _INLINE:
        out = pattern.sub(html, out)
    return out


def markdown(source: str) -> tuple[str, str]:
    """The title (the file's `#` heading) and the rest as HTML."""
    title, kind = "", ""
    html: list[str] = []
    items: list[str] = []

    def close_list() -> None:
        nonlocal items, kind
        if items:
            html.append(f"<{kind}>{''.join(f'<li>{i}</li>' for i in items)}</{kind}>")
        items, kind = [], ""

    for line in source.splitlines():
        stripped = line.strip()
        numbered = re.match(r"\d+\.\s+(.*)", stripped)
        if numbered or stripped.startswith("- "):
            wanted = "ol" if numbered else "ul"
            if kind != wanted:
                close_list()
                kind = wanted
            items.append(_inline(numbered.group(1) if numbered else stripped[2:]))
            continue
        close_list()
        if stripped.startswith("# "):
            title = stripped[2:]
        elif stripped.startswith("## "):
            html.append(f"<h2>{_inline(stripped[3:])}</h2>")
        elif stripped:
            html.append(f"<p>{_inline(stripped)}</p>")
    close_list()
    return title, "".join(html)


def help_route(need: Need) -> Route:
    # Read once at start: the file is part of the image, so a missing one stops admin there.
    title, body = markdown(DOC.read_text(encoding="utf-8"))

    async def event_bucket(request: Request) -> Response:
        session = await need(request, "admin.settings.read")
        return await page(
            request,
            title,
            f'<section class="lanstage-card">{body}</section>',
            session=session,
            crumb=(f"{BASE}/event#storage", "Event"),
            description_html=esc("The steps to get an S3-compatible bucket for the event's files."),
        )

    return Route("/event/storage/help", event_bucket, methods=["GET"])
