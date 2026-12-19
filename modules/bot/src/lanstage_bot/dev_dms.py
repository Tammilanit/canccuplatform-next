"""The dev DM allowlist (#1038; contracts/bot.md, Direct messages): a dev host (`LANSTAGE_VERSION`
`dev`) tries the platform on an event's real Discord server, so its bot sends a DM only to the
accounts the crew lead listed on the Discord page, and drops and logs every other one. The list is
the bot's setting `dev_dm_allowlist` (admin's `declarations/bot.yaml`): per event, never in
deploy/.env. A release host ignores it."""

from __future__ import annotations

import logging
import re

from lanstage_kit import KitError, tenant_scope
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .access import deps, event_admin
from .deps import Deps
from .stats import write_settings

log = logging.getLogger("lanstage_bot.dev_dms")

KEY = "dev_dm_allowlist"
MOST = 50
"""A test's people, not an event's crowd."""
SNOWFLAKE = re.compile(r"^[0-9]{17,20}$")


async def listed(d: Deps) -> list[str] | None:
    """The current event's allowlist; None while admin's settings cannot be read."""
    if d.settings is None:
        return None
    try:
        await d.settings.ensure()
    except Exception as exc:  # admin down, slow or answering an error
        log.warning("the dev DM allowlist was not read (%s)", type(exc).__name__)
        return None
    raw = d.settings.get(KEY)
    return [str(i) for i in raw if SNOWFLAKE.fullmatch(str(i))] if isinstance(raw, list) else []


async def allowed(d: Deps, discord_user_id: str) -> bool:
    """Whether a DM to the person may go. On a dev host a list that cannot be read lets nobody
    through: a test must never reach the event's real attendees."""
    if not d.dev:
        return True
    return discord_user_id in (await listed(d) or [])


def _ids(body: object) -> list[str]:
    if not isinstance(body, dict) or set(body) != {"discord_user_ids"}:
        raise _invalid("an object with discord_user_ids only")
    given = body["discord_user_ids"]
    if not isinstance(given, list) or not all(isinstance(i, str) for i in given):
        raise _invalid("discord_user_ids: a list of Discord user ids")
    # Blanks are the page's empty fields; the same id twice is kept once, in the order given.
    ids = list(dict.fromkeys(i.strip() for i in given if i.strip()))
    if not all(SNOWFLAKE.fullmatch(i) for i in ids):
        raise _invalid("discord_user_ids: Discord user ids (17 to 20 digits)")
    if len(ids) > MOST:
        raise _invalid(f"discord_user_ids: at most {MOST}")
    return ids


def _invalid(why: str) -> KitError:
    return KitError(why, status=400, code="invalid_request")


async def put_allowlist(request: Request) -> Response:
    ctx, session = await event_admin(request)
    try:
        body = await request.json()
    except ValueError:
        body = None
    ids = _ids(body)
    with tenant_scope(ctx["tenant_id"]):
        await write_settings(deps(request), {KEY: ids}, session.user_id)
    return JSONResponse({"discord_user_ids": ids})


ROUTES = [Route("/api/bot/dms/dev-allowlist", put_allowlist, methods=["PUT"])]
