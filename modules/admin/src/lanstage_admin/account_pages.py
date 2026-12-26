"""Your account and its Look page (#1600, look-390): each person picks the look of their own
organiser pages, at every event. A row is a button, so one tap keeps the choice with no script;
the next page, in any module, wears it (look_db.py)."""

from __future__ import annotations

from collections.abc import Awaitable, Callable

from lanstage_kit.rights import Session
from lanstage_kit.ui import esc, icon
from starlette.requests import Request
from starlette.responses import RedirectResponse, Response
from starlette.routing import Route

from .auth import Auth
from .auth_routes import OnEvent
from .look_db import set_look
from .pages import BASE, page

ACCOUNT = f"{BASE}/account"
LOOK = f"{ACCOUNT}/look"

# (value, title, what it does), in look-390's order.
CHOICES = (
    ("device", "Follow this device", "Light by day and dark at night, if your phone does that"),
    ("dark", "Dark", "As today"),
    ("light", "Light", "For bright rooms"),
    ("contrast", "High contrast", "Black on white, thicker lines"),
)
TITLES = {value: title for value, title, _ in CHOICES}


def look_view(current: str | None, saved: bool) -> str:
    # Until they pick, their pages stay as they were: Dark, as today.
    chosen = current or "dark"
    rows = "".join(
        f'<button class="lanstage-list__row lanstage-pick" type="submit" name="look" '
        f'value="{value}" aria-pressed="{"true" if value == chosen else "false"}">'
        '<span class="lanstage-pick__dot" aria-hidden="true"></span>'
        f'<span class="lanstage-list__main"><span class="lanstage-list__title">{esc(title)}</span>'
        f'<span class="lanstage-list__meta">{esc(hint)}</span></span></button>'
        for value, title, hint in CHOICES
    )
    done = (
        '<p class="lanstage-notice lanstage-notice--ok" role="status">'
        f"{icon('check-circle')}Saved. Your pages wear it at every event.</p>"
        if saved
        else ""
    )
    return (
        f'{done}<form class="lanstage-card lanstage-card--flush" method="post" action="{LOOK}">'
        f'<div class="lanstage-list" role="group" aria-label="Look">{rows}</div></form>'
        '<p class="lanstage-muted">Only for you, at every event. The screens and visitors\' pages '
        "keep the event's own theme.</p>"
    )


def account_view(session: Session) -> str:
    look = TITLES.get(session.look or "dark", "Dark")
    return (
        '<section class="lanstage-card lanstage-card--flush"><div class="lanstage-list">'
        f'<div class="lanstage-list__row"><span class="lanstage-avatar" aria-hidden="true">'
        f"{esc(''.join(w[0] for w in session.user_name.split()[:2]).upper() or '?')}</span>"
        f'<span class="lanstage-list__main"><span class="lanstage-list__title">'
        f'{esc(session.user_name)}</span><span class="lanstage-list__meta">Signed in with Discord'
        "</span></span></div>"
        f'<a class="lanstage-list__row" href="{LOOK}"><span class="lanstage-list__main">'
        '<span class="lanstage-list__title">Look</span>'
        f'<span class="lanstage-list__meta">{esc(look)}</span></span>{icon("right")}</a>'
        "</div></section>"
    )


def account_routes(
    auth: Auth,
    read_session: Callable[[str | None], Awaitable[Session]],
    on_event: OnEvent | None,
) -> list[Route]:
    async def signed_in(request: Request) -> Session:
        # Signed in is all these pages need: every person has their own look.
        return await read_session(request.headers.get("cookie"))

    async def account(request: Request) -> Response:
        session = await signed_in(request)
        return await page(
            request,
            "Your account",
            account_view(session),
            session=session,
            narrow=True,
            description_html="Who you are signed in as, and how your own pages look.",
        )

    async def look(request: Request) -> Response:
        session = await signed_in(request)
        return await page(
            request,
            "Look",
            look_view(session.look, request.query_params.get("saved") == "1"),
            session=session,
            narrow=True,
            crumb=(ACCOUNT, "Your account"),
            description_html="How your organiser pages look. Only you see it.",
        )

    async def save_look(request: Request) -> Response:
        session = await signed_in(request)
        form = await request.form()
        event = await set_look(auth.looks, auth.bus, session.user_id, str(form.get("look", "")))
        if on_event is not None:
            await on_event(event)  # this container's own cached sessions too
        return RedirectResponse(f"{LOOK}?saved=1", status_code=303)

    return [
        Route("/account", account, methods=["GET"]),
        Route("/account/look", look, methods=["GET"]),
        Route("/account/look", save_look, methods=["POST"]),
    ]
