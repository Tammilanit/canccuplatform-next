"""Who may see and change a part's settings, in admin's settings API and pages (#746): the kit's
rule (lanstage_kit.settings_rights), checked here on the server for every read and write, so a
module's Settings tab that draws a read-only form is a courtesy, never the guard."""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Collection

from lanstage_kit import MissingRight
from lanstage_kit.rights import Session
from lanstage_kit.settings_rights import (
    ADMIN,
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
    read: ReadSession,
    request: Request,
    module: str,
    *,
    write: bool,
    declared: Collection[str],
) -> Session:
    """The signed-in session if it may read (or, with `write`, change) the part's settings;
    raises NotSignedIn or MissingRight. `declared`: the modules whose settings admin declares."""
    session = await read(request.headers.get("cookie"))
    # A module that declares no settings has none its lead or crew could mean: rows written there
    # land where nothing reads them, so they stay the organisers', as admin's own do (#1538).
    checked = module if module in declared else ADMIN
    allowed = may_write_settings if write else may_read_settings
    if not allowed(session.rights, checked):
        raise MissingRight(_needs(checked, write))
    return session
