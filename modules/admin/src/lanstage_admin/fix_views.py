"""Fixes as HTML (#1304, the pack's sheets 06 and 07): a part card's Logs, Restart… and its
auto-restart switch on Stack health; the guarded restart dialog; a part's last lines; the Fixes
page (the rules with their switches, the log); the typed actions on an incident's page."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime
from typing import Any

from lanstage_kit.ui import esc, status_chip, time_label

from .alert_rules import Incident
from .alert_views import STACK, link_button, post
from .fix_engine import ACTION_WORDS
from .fix_guard import LiveWork
from .fix_rules import RULES
from .fix_store import FixRow
from .pages import BASE, part_name

FIXES = f"{BASE}/fixes"
SHOWS = (
    ("all", "Last 24 h"),
    ("auto", "Automatic"),
    ("people", "By people"),
    ("gave_up", "Gave up"),
)
RESULT_WORDS = {
    "running": ("info", "Running"),
    "done": ("ok", "Done"),
    "failed": ("down", "Failed"),
    "gave_up": ("down", "Gave up"),
    "blocked": ("degraded", "Waited"),
}
# What a restart drops, per part, for the dialog's first line (sheet 06 B); the rest say it plainly.
RESTART_SAYS = {
    "screen": "Every screen reconnects within seconds and keeps playing what it has.",
    "bot": "Discord commands and posts pause while every event's client connects again.",
    "tenants": "Every page waits a few seconds for the event's hostname to resolve again.",
}


def card_actions(part: str, restarts_today: int, auto_on: bool) -> str:
    """Sheet 06 A: "N restarts today", Logs, Restart…, and whether it restarts by itself."""
    n = f"{restarts_today} restart{'s' if restarts_today != 1 else ''} today"
    switch = (
        f'<form method="post" action="{FIXES}/rules/restart_down_part" '
        'class="lanstage-inline-form">'
        f'<input type="hidden" name="part" value="{esc(part)}">'
        f'<input type="hidden" name="on" value="{"0" if auto_on else "1"}">'
        '<button class="lanstage-switch-row lanstage-part__auto" type="submit" role="switch" '
        f'aria-checked="{"true" if auto_on else "false"}"><span>Restarts by itself when down'
        '</span><span class="lanstage-switch-look'
        f'{" lanstage-switch-look--on" if auto_on else ""}" aria-hidden="true"></span>'
        "</button></form>"
    )
    return (
        f'<p class="lanstage-muted lanstage-small">{esc(n)}</p>'
        '<div class="lanstage-part__acts">'
        + link_button(f"{STACK}/parts/{part}/logs", "Logs")
        + link_button(f"{STACK}/parts/{part}/restart", "Restart…")
        + f"</div>{switch}"
    )


def _live_lines(work: list[LiveWork]) -> str:
    if not work:
        return '<p class="lanstage-muted">No event is live.</p>'
    n = len(work)
    rows = "".join(
        f"<li><b>{esc(w.name)}</b>: "
        + esc(
            ", ".join(w.running)
            if w.running
            else ("what runs there could not be read" if w.unread else "nothing on air")
        )
        + "</li>"
        for w in work
    )
    return (
        '<div class="lanstage-window"><div>'
        f'<p class="lanstage-window__title">{n} event{"s are" if n > 1 else " is"} live</p>'
        f'<ul class="lanstage-restart-live">{rows}</ul>'
        "<p>An automatic restart waits while any of these runs (E8).</p></div></div>"
    )


def restart_dialog(part: str, work: list[LiveWork], failed: str = "") -> str:
    """Sheet 06 B, over Stack health: who it touches; while any event is live, the part's name
    typed to confirm."""
    name = part_name(part)
    says = RESTART_SAYS.get(part, f"Everything {name} does pauses for a few seconds.")
    typed = (
        '<label class="lanstage-field"><span class="lanstage-field__label">Type '
        f"<b>{esc(part)}</b> to restart it now</span>"
        '<input class="lanstage-input" name="confirm" autocomplete="off" required '
        f'aria-invalid="{"true" if failed else "false"}"></label>'
        if work
        else ""
    )
    error = f'<p class="lanstage-field__error" role="alert">{esc(failed)}</p>' if failed else ""
    return (
        '<div class="lanstage-sheet-backdrop">'
        f'<form method="post" action="{STACK}/parts/{esc(part)}/restart" class="lanstage-card '
        'lanstage-dialog lanstage-sheet" aria-labelledby="lanstage-restart-title">'
        f'<h2 class="lanstage-card__title" id="lanstage-restart-title">Restart {esc(name)}?</h2>'
        f'<p class="lanstage-card__desc">{esc(says)}</p>{_live_lines(work)}{typed}{error}'
        '<p class="lanstage-muted lanstage-small">Runs through the ops sidecar, which may only '
        "restart, inspect and read the logs of the stack's parts. Recorded with your name and "
        "the live events it touched.</p>"
        '<div class="lanstage-dialog__actions">'
        f'<a class="lanstage-button lanstage-button--secondary" href="{STACK}">Cancel</a>'
        '<button class="lanstage-button lanstage-button--danger" type="submit">Restart</button>'
        "</div></form></div>"
    )


def log_lines(part: str, lines: list[dict[str, Any]]) -> str:
    """Sheet 07 B: the last lines, redacted before they left the sidecar, newest last."""
    rows = "".join(
        f'<li><span class="lanstage-num lanstage-muted">{esc(str(line.get("at") or "")[11:19])}'
        f"</span><code>{esc(str(line.get('text') or ''))}</code></li>"
        for line in lines
    )
    body = (
        f'<ol class="lanstage-log-lines">{rows}</ol>'
        if rows
        else '<p class="lanstage-muted">It has written nothing yet.</p>'
    )
    here = f"{STACK}/parts/{esc(part)}/logs"
    return (
        '<section class="lanstage-card">'
        f'<h2 class="lanstage-card__title">{esc(part_name(part))} · last {len(lines)} lines</h2>'
        '<p class="lanstage-muted lanstage-small">Redacted by the kit\'s patterns before they '
        "leave the sidecar (D13). Newest last. Superadmin only (D12).</p>"
        f"{body}"
        '<div class="lanstage-dialog__actions">'
        + link_button(here, "Refresh")
        + link_button(f"{here}?download=1", "Download")
        + "</div></section>"
    )


def _switch_look(on: bool) -> str:
    return (
        f'<span class="lanstage-switch-look{" lanstage-switch-look--on" if on else ""}" '
        'aria-hidden="true"></span>'
    )


def _rule_row(key: str, on: bool, parts_on: Mapping[str, bool]) -> str:
    """Frame 07 A: the switch, the rule's name and scope, its default, the trigger, the limits."""
    rule = RULES[key]
    if key == "restart_down_part":
        # Switched per part from its card in Stack health; this one says whether any part has it
        # on and leads there.
        listed = ", ".join(part_name(p) for p, v in sorted(parts_on.items()) if v)
        on = bool(listed)
        said = f"{rule.title}: on for {listed}" if on else f"{rule.title}: on for no part yet"
        switch = (
            f'<a class="lanstage-rule-row__switch" href="{STACK}" '
            f'aria-label="{esc(said)}. Set per part in Stack health">{_switch_look(on)}</a>'
        )
    else:
        switch = (
            f'<form method="post" action="{FIXES}/rules/{key}" class="lanstage-inline-form">'
            f'<input type="hidden" name="on" value="{"0" if on else "1"}">'
            '<button class="lanstage-rule-row__switch" type="submit" role="switch" '
            f'aria-checked="{"true" if on else "false"}" aria-label="{esc(rule.title)}">'
            f"{_switch_look(on)}</button></form>"
        )
    where = "per part" if rule.scope == "platform" else "every event"
    default = "On by default" if rule.default_on else "Off by default"
    return (
        '<li class="lanstage-card lanstage-rule-row">'
        f'{switch}<div class="lanstage-rule-row__body">'
        f'<p class="lanstage-rule-row__head"><b>{esc(rule.title)}</b>'
        f'<span class="lanstage-muted lanstage-small">{where}</span>'
        f'<span class="lanstage-muted lanstage-small lanstage-rule-row__default">{default}</span>'
        f'</p><p class="lanstage-card__desc">{esc(rule.when)}</p>'
        f'<p class="lanstage-muted lanstage-small">{esc(rule.then)}</p></div></li>'
    )


def _shown(row: FixRow, show: str) -> bool:
    if show == "auto":
        return row.automatic
    if show == "people":
        return not row.automatic
    if show == "gave_up":
        return row.result == "gave_up"
    return True


def fixes_view(
    switches: Mapping[str, bool],
    parts_on: Mapping[str, bool],
    rows: list[tuple[str, FixRow]],
    show: str,
    names: Mapping[str, str],
) -> str:
    """Sheet 07 A: the rules, then every fix of the last 24 h (`rows`: where, the fix)."""
    rules = "".join(_rule_row(k, switches.get(k, False), parts_on) for k in RULES)
    chips = "".join(
        f'<a class="lanstage-chip" href="{FIXES}?show={k}"'
        + (' aria-current="true"' if k == show else "")
        + f">{label}</a>"
        for k, label in SHOWS
    )
    shown = [(where, r) for where, r in rows if _shown(r, show)]
    body = "".join(_log_row(where, r, names) for where, r in shown)
    table = (
        '<div class="lanstage-card lanstage-card--flush"><table class="lanstage-table">'
        '<thead><tr><th>Time</th><th>Subject</th><th class="lanstage-hide-phone">Action</th>'
        '<th class="lanstage-hide-phone">By</th><th>Result</th>'
        f"</tr></thead><tbody>{body}</tbody></table></div>"
        if body
        else '<p class="lanstage-muted">No fix in the last 24 hours.</p>'
    )
    return (
        '<section><h2 class="lanstage-section-title">Auto-fix rules</h2>'
        f'<ul class="lanstage-rule-rows">{rules}</ul>'
        '<p class="lanstage-muted lanstage-small">Restart a part: turned on per part, from its '
        f'card in <a href="{STACK}">Stack health</a>. Never for a muted subject (E7).</p>'
        '</section><section><div class="lanstage-log-head">'
        '<h2 class="lanstage-section-title">Log</h2>'
        f'<nav class="lanstage-chips" aria-label="Show">{chips}</nav></div>{table}'
        '<p class="lanstage-muted lanstage-small">Each fix by a person is also in the audit log '
        "with their name (O4). Reading a part's lines is recorded too, but is not a fix."
        "</p></section>"
    )


def _log_row(where: str, r: FixRow, names: Mapping[str, str]) -> str:
    tone, word = RESULT_WORDS.get(r.result, ("info", r.result))
    by = "automatic" if r.automatic else names.get(r.actor_user_id or "", "someone")
    subject = f"{where} · {r.name}" if where else r.name
    said = _said(r.result, word, r.detail)
    action = ACTION_WORDS.get(r.action, r.action)
    return (
        f'<tr><td class="lanstage-num">{time_label(r.at, "UTC")}</td><td>{esc(subject)}'
        '<span class="lanstage-show-phone">'
        f'<span class="lanstage-table__sub">{esc(action)} · {esc(by)}</span></span></td>'
        f'<td class="lanstage-hide-phone">{esc(action)}</td>'
        f'<td class="lanstage-hide-phone">{esc(by)}</td>'
        f"<td>{status_chip(tone, said, word)}</td></tr>"
    )


def _said(result: str, word: str, detail: str) -> str:
    """What happened, as frame 07 A words it: the detail itself where it says it ("Back in 14 s",
    "Token refused"), after the word where it only qualifies it ("Gave up after 3 …")."""
    if not detail:
        return word
    if result == "gave_up":
        return f"{word} {detail}"
    if result == "blocked":
        return f"{word}: {detail}"
    return detail[:1].upper() + detail[1:]


def incident_fixes(inc: Incident, href: str, can: set[str]) -> str:
    """The typed actions an incident's subject has (D11), for who holds their right."""
    if inc.closed_at is not None:
        return ""
    acts = []
    if inc.subject.startswith("screen:") and "screen" in can:
        acts += [post(f"{href}/reload", "Reload"), post(f"{href}/identify", "Identify")]
    if inc.subject == "bot" and "bot" in can:
        acts.append(post(f"{href}/reconnect", "Reconnect"))
    if inc.subject.startswith("part:") and "part" in can:
        part = inc.subject.removeprefix("part:")
        acts += [
            link_button(f"{STACK}/parts/{part}/logs", "Logs"),
            link_button(f"{STACK}/parts/{part}/restart", "Restart…"),
        ]
    return "".join(acts)


def restarts_today(rows: list[FixRow], part: str, now: datetime) -> int:
    day = now.date()
    return sum(
        1
        for r in rows
        if r.subject == f"part:{part}"
        and r.action == "restart"
        and r.result == "done"
        and r.at.date() == day
    )
