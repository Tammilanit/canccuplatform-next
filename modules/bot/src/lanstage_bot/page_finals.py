"""The Discord page's Finals tab (#1721; drawings conn-1280 and conn-390): the mini tourney's
connection, whether this bot answers `/finals` (#1722) and Finals on the screens. Its changes go
to the contract's API through discord.js: `PUT /api/bot/finals/connection`,
`PUT /api/bot/finals/command` and `PUT /api/bot/finals/screens`. Shown to whoever reads the page;
the changes to whoever holds the bot's settings right (O5)."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any

from lanstage_kit import ui
from lanstage_kit.settings_rights import may_write_settings
from lanstage_kit.ui import esc, tooltip

from .finals_settings import HIGH, LOW
from .page_web import BASE, View, button, form, time_words

CONNECTION_API = "/api/bot/finals/connection"
SCREENS_API = "/api/bot/finals/screens"
COMMAND_API = "/api/bot/finals/command"
COMMAND_WHY = "One bot at a time answers it in a server: leave it off while another bot does."
DISCORD_API = "/api/bot/finals/discord"
ONE_BOT = (
    "One bot at a time in a server: turn the old bot's /finals and its posts off before you turn"
    " this on. The posts go to the Finals channel (Channels); the crew's messages go to Alerts"
    " either way."
)
ABOUT = (
    "Finals is the mini tourney for the game's finals: its own app, where players sign up and"
    " report. Connect it once with its address and key, and the platform knows what happens in"
    " it: the screens show sign-up, the teams, the bracket and the champions."
)
FINALS_WORD = re.compile(r"\bfinals\b", re.IGNORECASE)
ROWS = (
    ("signup_minutes", "Sign-up open", "How long it stays up"),
    ("teams_minutes", "The teams", "How long they stay up"),
    ("round_minutes", "A new round", "How long the bracket has the main spot"),
    ("champions_minutes", "The champions", "How long they are celebrated"),
)


def writes(view: View) -> bool:
    return not view.archived and may_write_settings(view.session.rights, "bot")


def _when(view: View, value: str | None) -> str:
    if value is None:
        return ""
    return time_words(datetime.fromisoformat(value.replace("Z", "+00:00")), view.zone, view.now)


def _season_line(season: dict[str, Any] | None) -> str:
    if season is None:
        return "No season yet"
    words = {
        "register": f"sign-up open · {season['signed_up']} of {season['capacity']}",
        "active": "being played",
        "finished": "finished",
        "cancelled": "cancelled",
    }
    return f"{season['name']} · {words.get(season['state'], season['state'])}"


def state_line(view: View, conn: dict[str, Any]) -> str:
    """One line for the connection's state, and the season under it."""
    if conn["failing_since"] is not None:
        icon, tone = "alert", "down"
        head = f"Not answering since {_when(view, conn['failing_since'])}"
        sub = "The screens keep the last state 10 minutes, then leave Finals out."
    elif conn["answered_at"] is None:
        icon, tone = "clock", "plain"
        head, sub = "Connected · not read yet", "The first read is on its way."
    else:
        icon, tone = "check-circle", "ok"
        head = f"Connected · checked {_when(view, conn['answered_at'])}"
        sub = _season_line(conn["season"])
    return (
        f'<div class="bot-finals__state bot-finals__state--{tone}">{ui.icon(icon)}'
        f'<div><p class="bot-finals__head">{esc(head)}</p>'
        f'<p class="lanstage-muted">{esc(sub)}</p></div></div>'
    )


def _field(label: str, control: str, hint: str = "") -> str:
    tip = f'<p class="lanstage-field__hint">{esc(hint)}</p>' if hint else ""
    return (
        f'<label class="lanstage-field"><span class="lanstage-field__label">{esc(label)}</span>'
        f"{control}{tip}</label>"
    )


def connection(view: View, conn: dict[str, Any]) -> str:
    connected = conn["connected"]
    lead = state_line(view, conn) if connected else f'<p class="lanstage-muted">{esc(ABOUT)}</p>'
    address = esc(conn.get("address") or "")
    public = esc(conn.get("public_address") or "")
    if not writes(view):
        shown = f'<p class="bot-finals__address">{address}</p>' if connected else ""
        shown += command(view, conn) if connected else ""
        return f'<section class="bot-finals__app"><h2>The mini tourney</h2>{lead}{shown}</section>'
    key_input = (
        '<input class="lanstage-input" type="password" name="key" autocomplete="off"'
        ' data-bot-null maxlength="512"'
    )
    if conn.get("key_set"):  # left closed, the key stays as stored (for the same address)
        key = (
            '<details class="bot-finals__key"><summary><span>Saved. Never shown again.</span>'
            '<span class="lanstage-link">Replace</span></summary>'
            f'{key_input} aria-label="New key"></details>'
        )
    else:
        key = f"{key_input} required>"
    fields = (
        _field(
            "Address",
            f'<input class="lanstage-input" type="url" name="address" required value="{address}"'
            ' placeholder="https://finals.example.org" maxlength="200">',
        )
        + _field("Key", key, "The app's provider key. A new address needs it typed again.")
        + (
            '<details class="bot-finals__more"><summary>People open another address</summary>'
            + _field(
                "Address people open",
                f'<input class="lanstage-input" type="url" name="public_address" data-bot-null'
                f' value="{public}" maxlength="200">',
                "Empty: the same address.",
            )
            + "</details>"
        )
    )
    actions = button("Test and save", "primary", type="submit")
    target = conn.get("public_address") or conn.get("address")
    if connected and target:
        actions += (
            f'<a class="lanstage-button lanstage-button--secondary" href="{esc(target)}"'
            ' target="_blank" rel="noopener noreferrer">Open the mini tourney ↗</a>'
        )
    body = f'{fields}<div class="bot-finals__actions">{actions}</div>'
    done = f"{BASE}/finals?done=finals_saved"
    return (
        f'<section class="bot-finals__app"><h2>The mini tourney</h2>{lead}'
        f"{form(CONNECTION_API, 'PUT', done, body)}"
        f"{command(view, conn) if connected else ''}</section>"
    )


def command(view: View, conn: dict[str, Any]) -> str:
    """`/finals` in Discord: off by default, apart from the screens (#1722)."""
    on = bool(conn.get("command"))
    if writes(view):
        checked = " checked" if on else ""
        control = form(
            COMMAND_API,
            "PUT",
            f"{BASE}/finals?done=finals_command",
            f'<input class="lanstage-switch" type="checkbox" name="on" role="switch" data-bot-bool'
            f' data-bot-autosubmit aria-label="This bot answers /finals"{checked}>',
        )
    else:
        chip = ("ok", "On", "This bot answers /finals.")
        control = ui.status_chip(*(chip if on else ("plain", "Off", "Another bot may answer it.")))
    return (
        '<ul class="bot-finals__rows bot-finals__command"><li class="bot-finals__row"><div>'
        "<p>This bot answers <code>/finals</code></p>"
        f'<p class="lanstage-muted">{esc(COMMAND_WHY)}</p></div>{control}</li></ul>'
    )


def _stepper(key: str, value: int) -> str:
    fid = f"finals-{key}"

    def step(n: int, words: str, sign: str) -> str:
        return tooltip(
            f'<button type="button" class="lanstage-stepper__button" data-lanstage-step="{n}"'
            f' data-lanstage-for="{fid}" aria-label="{words}">{sign}</button>',
            words,
            repeats_label=True,
        )

    control = (
        f'<input class="lanstage-input" id="{fid}" type="number" name="{key}" data-bot-int'
        f' min="{LOW}" max="{HIGH}" step="1" value="{value}" required>'
        '<span class="bot-finals__unit">min</span>'
    )
    return (
        f'<span class="lanstage-stepper">{step(-1, "Less", "&minus;")}{control}'
        f"{step(1, 'More', '+')}</span>"
    )


def screens(view: View, settings: dict[str, Any], items: list[dict[str, Any]] | None) -> str:
    can = writes(view)
    checked = " checked" if settings["show"] else ""
    show = (
        f'<input class="lanstage-switch" type="checkbox" name="show" role="switch" data-bot-bool'
        f' aria-label="Show Finals"{checked}{"" if can else " disabled"}>'
    )
    rows = [
        f'<li class="bot-finals__row"><div><p>Show Finals</p><p class="lanstage-muted">'
        f"Off hides it from every screen.</p></div>{show}</li>"
    ]
    for key, label, what in ROWS:
        value = settings[key]
        control = _stepper(key, value) if can else f"<span>{value} min</span>"
        rows.append(
            f'<li class="bot-finals__row"><div><p>{esc(label)}</p>'
            f'<p class="lanstage-muted">{esc(what)}</p></div>{control}</li>'
        )
    body = f'<ul class="bot-finals__rows">{"".join(rows)}</ul>'
    if can:
        body += f'<div class="bot-finals__actions">{button("Save", type="submit")}</div>'
        body = form(SCREENS_API, "PUT", f"{BASE}/finals?done=finals_screens", body)
    return (
        f'<section class="bot-finals__screens"><h2>On the screens</h2>{body}'
        f'<p class="lanstage-muted lanstage-small">{esc(run_of_show(view, items))}</p></section>'
    )


def discord(view: View, command: bool | None) -> str:
    """The `/finals` switch (off by default): this bot answers `/finals` and posts the news."""
    can = writes(view)
    checked = " checked" if command else ""
    switch = (
        f'<input class="lanstage-switch" type="checkbox" name="command" role="switch"'
        f' data-bot-bool aria-label="/finals here"{checked}{"" if can else " disabled"}>'
    )
    body = (
        '<ul class="bot-finals__rows"><li class="bot-finals__row"><div>'
        f'<p>/finals and the channel posts</p><p class="lanstage-muted">{esc(ONE_BOT)}</p></div>'
        f"{switch}</li></ul>"
    )
    if can:
        body += f'<div class="bot-finals__actions">{button("Save", type="submit")}</div>'
        body = form(DISCORD_API, "PUT", f"{BASE}/finals?done=finals_discord", body)
    return f'<section class="bot-finals__discord"><h2>In Discord</h2>{body}</section>'


def run_of_show(view: View, items: list[dict[str, Any]] | None) -> str:
    """Which run-of-show items count as Finals: those with Finals in their title (D11 B)."""
    if items is None:
        return "The run of show does not answer now."
    found = [
        i
        for i in items
        if i.get("status") != "cancelled" and FINALS_WORD.search(str(i.get("title") or ""))
    ]
    if not found:
        return "No run-of-show item counts as Finals. Add one with Finals in its title."
    named = ", ".join(
        f"{i['title']}, {time_words(i['starts_at'], view.zone, view.now)}" for i in found[:3]
    )
    return f"In the run of show: {named}"


def body(
    view: View,
    conn: dict[str, Any],
    settings: dict[str, Any],
    items: list[dict[str, Any]] | None,
    command: bool | None = False,
) -> str:
    """Not connected: what Finals is, and the two fields; connected: both halves, the Discord
    switch under the connection."""
    if not conn["connected"]:
        return f'<div class="bot-finals">{connection(view, conn)}</div>'
    side = f'<div class="bot-finals__side">{connection(view, conn)}{discord(view, command)}</div>'
    return f'<div class="bot-finals">{side}{screens(view, settings, items)}</div>'
