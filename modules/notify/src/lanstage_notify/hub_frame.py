"""The hub's one menu on Notify's attendee pages (#1555): the front door, Play, check-in's done
page and privacy. The kit draws it (lanstage_kit.ui_hub, from packages/ui's hub-bar.json); this
only reads who is signed in and the event's flags for it."""

from __future__ import annotations

import os
from pathlib import Path
from urllib.parse import quote

from lanstage_kit import AdminUnavailable, ui
from lanstage_kit.rights import Session
from starlette.requests import Request

from .access import session_of, tenant_of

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
) -> str:
    """The menu for this page: `current` its entry, `back` its path as the browser has it, where
    Sign in comes back to."""
    return ui.hub_bar(
        event_name=event.name if event is not None else None,
        current=current,
        flags=tenant_of(request)["flags"],
        viewer=session,
        sign_in=f"{SIGN_IN}?next={quote(back, safe='')}",
        spec=ui.hub_spec(HUB_BAR),
    )
