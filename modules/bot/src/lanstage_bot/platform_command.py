"""`/platform status` in an event's guild, and the buttons on its alert messages (#1303; U4, U16,
D5, L5, E13 of the step 10 plan; contracts/bot.md, Commands and Alerts in Discord).

`/platform status` answers only the asker with the event's view: what needs the crew now, and
whether alerts are being sent. Acknowledge and Mute 1 h act as the person, through an acting
token for module `admin`, on admin's own ack and mute: admin checks `admin.alerts.ack` or
`admin.alerts.mute` and audits the person. Someone with no account, or no member, gets the
framework's sign-in answer (E13). The buttons sit on a lasting message, so they never get old
(`lasting`): a closed incident answers that it is back. The platform guild's own `/platform` is
platform_guild.py's."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from lanstage_kit.alert_message import STATES

from .components import Component
from .framework import Button, Command, Context, Reply, Subcommand

HEALTH = "/admin/health-view"
INCIDENTS = "/api/admin/incidents"


def _since(iso: str | None) -> str:
    return f"<t:{int(datetime.fromisoformat(iso).timestamp())}:t>" if iso else ""


def incident_line(inc: dict[str, Any]) -> str:
    """One open incident as `/platform status` lists it."""
    word = STATES.get(str(inc.get("state") or "down"), "Down")
    acked = ", acked" if inc.get("acked_at") else ""
    return f"{word}: {inc.get('title')} (since {_since(inc.get('opened_at'))}{acked})"


async def status(ctx: Context) -> Reply:
    found = await ctx.act("admin", "GET", f"{INCIDENTS}?state=open", None)
    incidents = found.get("incidents") or []
    count = len(incidents)
    needs = "all clear" if count == 0 else f"{count} {'needs' if count == 1 else 'need'} you"
    title = f"{ctx.event_name}: {needs}"
    lines = [incident_line(i) for i in incidents[:10]]
    if count > 10:
        lines.append(f"… and {count - 10} more on Health.")
    window = "sent now" if found.get("in_window") else "not sent now: outside the alert window"
    lines.append(f"Alerts are {window}.")
    page = ctx.page(HEALTH)
    buttons = [] if page is None else [Button("Open Health", url=page, style="link")]
    return Reply(embeds=[{"title": title[:256], "description": "\n".join(lines)}], buttons=buttons)


async def on_button(ctx: Context, component: Component, values: dict[str, str]) -> Reply:
    incident = component.args
    if component.step == "ack":
        await ctx.act("admin", "POST", f"{INCIDENTS}/{incident}/ack", {})
        return Reply("Acked: the reminders stop. The message shows who is on it.")
    if component.step == "mute":
        await ctx.act("admin", "POST", f"{INCIDENTS}/{incident}/mute", {"for": "1h"})
        return Reply("Muted for 1 hour. It still shows on Health.")
    return Reply("That did not work. Try again later.")


ERRORS = {
    "incident_closed": {"en": "It is back already: there is nothing to ack or mute."},
    "not_found": {"en": "That incident is not this event's."},
    "busy": {"en": "It changed just now. Try again in a moment."},
}


PLATFORM = Command(
    name="platform",
    flag=None,
    description={"en": "How the event is doing", "fi": "Miten tapahtumalla menee"},
    run=status,
    subcommands=(
        Subcommand(
            "status",
            {"en": "What needs the crew now (only you see it)", "fi": "Mikä vaatii crew'ta nyt"},
        ),
    ),
    on_component=on_button,
    right_names={
        "admin.health.read": {"en": "Health"},
        "admin.alerts.ack": {"en": "Acknowledge alerts"},
        "admin.alerts.mute": {"en": "Mute alerts"},
    },
    errors=ERRORS,
    lasting=True,
)
