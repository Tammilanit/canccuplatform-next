"""The Overview's statistics (#917; contracts/bot.md, Counts): what the screens' top games, peaks
and graphs count, and the event admin's "Start the statistics from now", so a trial on the real
server before the event never reaches the event's own screens. Nothing is deleted: the reset only
moves where counting starts, and it can be undone."""

from __future__ import annotations

from lanstage_kit.ui import esc

from .page_web import BASE, View, button, form, time_words
from .play_time import Window

SETTINGS = "/admin/settings/bot"
ASK = (
    "Start the statistics from now? The screens' top games, peaks and graphs count only from "
    "this minute. Nothing is deleted, and you can count from the first count again."
)


def statistics(view: View, w: Window) -> str:
    since = (
        f"counted from {time_words(w.since, view.zone, view.now)}"
        if w.since is not None
        else "from the bot's first count"
    )
    line = (
        f"The screens' top games add up player-hours over the last {w.hours} hours, {since}. "
        "Their peaks and graphs count from the same moment."
    )
    actions = ""
    if view.writes:
        actions = form(
            "/api/bot/stats/since",
            "POST",
            f"{BASE}/?done=stats_reset",
            button("Start the statistics from now"),
            confirm=ASK,
        )
        if w.since is not None:
            actions += form(
                "/api/bot/stats/since",
                "DELETE",
                f"{BASE}/?done=stats_cleared",
                button("Count from the first count again", "ghost"),
            )
        actions += f'<a class="lanstage-small" href="{SETTINGS}">Change the hours in Settings</a>'
        actions = f'<div class="bot-stats__actions">{actions}</div>'
    return (
        '<section class="bot-stats"><h2 class="bot-h2">Statistics on the screens</h2>'
        f'<p class="lanstage-muted">{esc(line)}</p>{actions}</section>'
    )
