"""Finals on the screens: the bot's settings that say whether Finals shows and how long each card
has the main spot (contracts/bot.md, Settings; declared in modules/admin/declarations/bot.yaml).
Read with the event's tenant set; the defaults hold while admin does not answer."""

from __future__ import annotations

import logging
from typing import Any

from lanstage_kit import tenant_scope

from . import enabled
from .deps import Deps

log = logging.getLogger("lanstage_bot.finals_settings")

FLAG = "finals.enabled"
SHOW = "finals_show"
MINUTES = {
    "finals_signup_minutes": 15,
    "finals_teams_minutes": 10,
    "finals_round_minutes": 5,
    "finals_champions_minutes": 10,
}
LOW, HIGH = 1, 60


def on(ctx: Any) -> bool:
    """Finals at this event: the event live or ended but not archived, the bot and Finals on."""
    return enabled.serving(ctx) and ctx["flags"].get(FLAG, True) is not False


async def screens(d: Deps, tenant: str) -> dict[str, Any]:
    """`{"show": bool, "signup_minutes": …, "teams_minutes": …, "round_minutes": …,
    "champions_minutes": …}`."""
    out: dict[str, Any] = {"show": True}
    out |= {k.removeprefix("finals_"): v for k, v in MINUTES.items()}
    if d.settings is None:
        return out
    with tenant_scope(tenant):
        try:
            await d.settings.ensure()
        except Exception:
            log.warning("admin's settings do not answer: the Finals defaults hold")
            return out
        show = d.settings.get(SHOW)
        if isinstance(show, bool):
            out["show"] = show
        for key in MINUTES:
            value = d.settings.get(key)
            if isinstance(value, int) and not isinstance(value, bool) and LOW <= value <= HIGH:
                out[key.removeprefix("finals_")] = value
    return out


COMMAND = "finals_command"


async def command(d: Deps, tenant: str) -> bool | None:
    """The Finals tab's `/finals` switch (off by default): this bot answers `/finals` and posts
    the channel's Finals news. One bot at a time in a server, so the old bot's posts are never
    doubled. None while admin does not answer: a post then waits, as it cannot be known."""
    if d.settings is None:
        return False
    with tenant_scope(tenant):
        try:
            await d.settings.ensure()
        except Exception:
            log.warning("admin's settings do not answer: the Finals posts wait")
            return None
        return d.settings.get(COMMAND) is True
