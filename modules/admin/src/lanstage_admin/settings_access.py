"""Who may see and change a part's settings, in admin's settings API and pages (#746): the kit's
rule (lanstage_kit.settings_rights), checked here on the server for every read and write, so a
module's Settings tab that draws a read-only form is a courtesy, never the guard."""

from __future__ import annotations

from collections.abc import Awaitable, Callable

from lanstage_kit import MissingRight
from lanstage_kit.rights import Session
from lanstage_kit.settings_rights import (
    ORGANISER_READ,
    ORGANISER_WRITE,
    may_read_settings,
    may_write_settings,
    settings_write_right,
)
from starlette.requests import Request

ReadSession = Callable[[str | None], Awaitable[Session]]


def _needs(module: str, write: bool) -> str:
    organiser = ORGANISER_WRITE if write else ORGANISER_READ
    if module == "admin":
        return f"needs right {organiser}"
    other = settings_write_right(module) if write else f"a right of {module}"
    return f"needs right {organiser} or {other}"


async def settings_session(
    read: ReadSession, request: Request, module: str, *, write: bool
) -> Session:
    """The signed-in session if it may read (or, with `write`, change) the part's settings;
    raises NotSignedIn or MissingRight."""
    session = await read(request.headers.get("cookie"))
    allowed = may_write_settings if write else may_read_settings
    if not allowed(session.rights, module):
        raise MissingRight(_needs(module, write))
    return session
