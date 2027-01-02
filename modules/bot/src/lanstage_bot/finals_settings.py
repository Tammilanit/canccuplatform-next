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
# #1723: the sign-up and teams cards have the main spot 3 minutes. `finals_round_minutes` is
# deprecated: no card of its own reads it (a round's news is a result's card), so the tab hides
# it and a save leaves it as stored. #1724: the champions' whole screen is 3 minutes, and the reader
# counts champions as news on a first read only within that time.
MINUTES = {
    "finals_signup_minutes": 3,
    "finals_teams_minutes": 3,
    "finals_round_minutes": 5,
    "finals_champions_minutes": 3,
}
DEPRECATED = {"finals_round_minutes"}
LOW, HIGH = 1, 60
# A result's card, in seconds: 90 is the platform's shortest normal hold (Moments' floor).
RESULT = "finals_result_seconds"
RESULT_DEFAULT, RESULT_LOW, RESULT_HIGH = 90, 30, 600


def on(ctx: Any) -> bool:
    """Finals at this event: the event live or ended but not archived, the bot and Finals on."""
    return enabled.serving(ctx) and ctx["flags"].get(FLAG, True) is not False


async def screens(d: Deps, tenant: str) -> dict[str, Any]:
    """`{"show": bool, "signup_minutes": …, "teams_minutes": …, "round_minutes": …,
    "champions_minutes": …, "result_seconds": …}`."""
    out: dict[str, Any] = {"show": True}
    out |= {k.removeprefix("finals_"): v for k, v in MINUTES.items()}
    out["result_seconds"] = RESULT_DEFAULT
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
        result = d.settings.get(RESULT)
        if isinstance(result, int) and not isinstance(result, bool):
            if RESULT_LOW <= result <= RESULT_HIGH:
                out["result_seconds"] = result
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
