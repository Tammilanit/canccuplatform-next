"""Which language the bot speaks (#1607; D15 A of docs/briefs/step-14-hardening.md).

What it posts in the event's Discord (the board, food orders, run-of-show and announcement posts,
match rooms) is in the event's language: admin's own `language` setting (contracts/admin.md). An
answer only one person sees is in that person's own choice, the one they made on the hub's
Language page (Notify keeps a member's, `GET /api/notify/me`, read as the person through the
acting token), else in the event's. Nobody chose anything for a server no event owns, so the
answers there follow the person's Discord language. Crew alerts and the platform's messages stay
English and never ask.

An answer that goes before Discord's first callback reads only what is kept (`kept`): asking
admin or Notify then could miss Discord's 3 seconds."""

from __future__ import annotations

import asyncio
import logging
import secrets
import time

from lanstage_kit import i18n, tenant_scope
from lanstage_kit.access import TenantContext

from .deps import Deps

log = logging.getLogger("lanstage_bot.speech")

OWN_FOR_S = 60.0
"""How long a person's choice is kept here: a change on the hub reaches the bot within a minute,
and a burst of buttons asks Notify once."""
ASK_S = 2.0
"""What the person's choice may take of a command's 10 seconds before the event's is used."""
KEPT_AT_MOST = 5000

_own: dict[tuple[str, str], tuple[float, str | None]] = {}


def discord(locale: str | None) -> str:
    """Discord's locale (`fi`, `en-US` …) as one of the platform's languages, else English."""
    return i18n.language_of((locale or "").split("-")[0].lower())


async def event(d: Deps, tenant: str) -> str:
    """The event's language; English while admin does not answer."""
    if d.event_settings is None:
        return "en"
    with tenant_scope(tenant):
        try:
            await d.event_settings.ensure()
        except Exception:  # admin down: the post still goes, in English
            log.warning("the event's language of %s could not be read", tenant)
            return "en"
        return i18n.language_of(d.event_settings.get("language", "en"))


def kept_event(d: Deps, tenant: str) -> str:
    """The event's language as last read, English when it never was."""
    if d.event_settings is None:
        return "en"
    with tenant_scope(tenant):
        return i18n.language_of(d.event_settings.get("language", "en"))


def kept(d: Deps, tenant: str, discord_user_id: str) -> str:
    """A person's language from what is kept: their choice when it is, else the event's."""
    found = _own.get((tenant, discord_user_id))
    own = found[1] if found is not None and found[0] > time.monotonic() else None
    return own or kept_event(d, tenant)


async def _choice(d: Deps, ctx: TenantContext, discord_user_id: str) -> str | None:
    answer = await d.acting.call(
        tenant=ctx["tenant_id"],
        host=ctx["primary_hostname"],
        discord_user_id=discord_user_id,
        module="notify",
        method="GET",
        path="/api/notify/me",
        json=None,
        idempotency_key=f"language-{secrets.token_hex(8)}",  # a read: never a stored answer
    )
    return i18n.choice_of((answer or {}).get("language"))


async def own(d: Deps, ctx: TenantContext, discord_user_id: str) -> str | None:
    """The person's own choice; None for none, for someone who is not a member, and when Notify
    does not answer in time (the event's then)."""
    tenant, now = ctx["tenant_id"], time.monotonic()
    found = _own.get((tenant, discord_user_id))
    if found is not None and found[0] > now:
        return found[1]
    if d.acting is None:
        return None
    try:
        chosen = await asyncio.wait_for(_choice(d, ctx, discord_user_id), ASK_S)
    except Exception as exc:  # no account, Notify off or down: nobody's choice to follow
        log.info("no language choice read for a person of %s: %s", tenant, type(exc).__name__)
        chosen = None
    if len(_own) >= KEPT_AT_MOST:
        _own.clear()
    _own[(tenant, discord_user_id)] = (now + OWN_FOR_S, chosen)
    return chosen


async def person(d: Deps, ctx: TenantContext, discord_user_id: str) -> str:
    """The language of an answer only this person sees."""
    return await own(d, ctx, discord_user_id) or await event(d, ctx["tenant_id"])


def forget() -> None:
    """Tests: every person's kept choice goes."""
    _own.clear()
