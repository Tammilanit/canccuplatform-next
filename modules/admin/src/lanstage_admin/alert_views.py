"""Health for event crew (sheets 02 and 03, plan-alert-settings) and the superadmin's Stack health
(plan-stack-health), as HTML: incident cards, the event's own parts, the coarse platform word,
an incident's page, the day's history and the alert window's line."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import datetime

from lanstage_kit.ui import esc, icon, status_chip, time_label
from lanstage_kit.ui_base import tabs_nav

from .alert_kinds import KINDS, words
from .alert_rules import Fact, Incident
from .health import Check
from .health_view import DEVICES, DISCORD
from .pages import BASE

HEALTH = f"{BASE}/health-view"
STACK = f"{BASE}/stack"
STATE_CHIP = {"down": "down", "slow": "degraded", "keeps_changing": "degraded"}
WORD_CHIP = {"ok": "ok", "slow": "degraded", "down": "down"}
WORD_TEXT = {"ok": "OK", "slow": "Slow", "down": "Down"}
MUTES = (("15m", "15 min"), ("1h", "1 hour"), ("until_0600", "Until 06:00"))
END_MUTE = ("event_end", "Until the event ends")
SEEN = {
    "opened": "Incident opened",
    "not_sent": "Not sent: outside the window",
    "told": "Told the crew",
    "reminded": "Reminded the crew",
    "acked": "Acked",
    "muted": "Muted",
    "unmuted": "Mute ended by hand",
    "mute_ended": "Mute ended",
    "changed": "Changed",
    "keeps_changing": "Keeps changing: said once, quiet until it holds 5 min",
    "holds": "Holds again",
    "joined": "Joined a larger incident",
    "recovered": "Back",
}


def health_tabs(here: str) -> str:
    return tabs_nav(
        "Health",
        [
            (HEALTH, "Now", here == "now"),
            (f"{HEALTH}/history", "History", here == "history"),
            (f"{HEALTH}/alerts", "Alert settings", here == "alerts"),
        ],
    )


def _ago(inc: Incident, now: datetime) -> str:
    minutes = int(((inc.closed_at or now) - inc.opened_at).total_seconds() // 60)
    return f"{minutes} min" if minutes < 120 else f"{minutes // 60} h"


def _badge(inc: Incident) -> str:
    state = "keeps_changing" if inc.keeps_changing else inc.state
    label = "Keeps changing" if inc.keeps_changing else KINDS[inc.kind].badge
    return status_chip(STATE_CHIP.get(state, "down"), label, f"{label}: {inc.kind}")


def told_line(inc: Incident, zone: str, names: Mapping[str, str]) -> str:
    if inc.muted_until is not None:
        return f"Muted until {time_label(inc.muted_until, zone)}"
    if inc.acked_at is not None:
        who = names.get(inc.acked_by or "", "someone")
        return f"Acked by {who} at {time_label(inc.acked_at, zone)}"
    if inc.told_at is None:
        return "Not sent: outside the window"
    return f"Told the crew at {time_label(inc.told_at, zone)} · not acked"


def _post(action: str, label: str, cls: str = "secondary", fields: str = "") -> str:
    return (
        f'<form method="post" action="{esc(action)}" class="lanstage-inline-form">{fields}'
        f'<button class="lanstage-button lanstage-button--{cls} lanstage-button--sm" '
        f'type="submit">{esc(label)}</button></form>'
    )


def incident_card(
    inc: Incident, base: str, now: datetime, zone: str, names: Mapping[str, str]
) -> str:
    said = words(inc.kind, inc.name, subject=inc.subject, parts=inc.parts, detail=inc.detail)
    href = f"{base}/incidents/{inc.id}"
    actions = []
    if inc.acked_at is None:
        actions.append(_post(f"{href}/ack", "Ack", "primary"))
    actions.append(
        f'<a class="lanstage-button lanstage-button--secondary lanstage-button--sm" '
        f'href="{esc(href)}">Open</a>'
    )
    return (
        '<article class="lanstage-card lanstage-incident">'
        f'<p class="lanstage-incident__head">{_badge(inc)}'
        f'<span class="lanstage-muted">{_ago(inc, now)}</span></p>'
        f'<h3 class="lanstage-card__title"><a href="{esc(href)}">{esc(said.title)}</a></h3>'
        f'<p class="lanstage-card__desc">{esc(said.still_works)}</p>'
        f'<p class="lanstage-muted">{esc(told_line(inc, zone, names))}</p>'
        f'<div class="lanstage-card__foot lanstage-incident__actions">{"".join(actions)}</div>'
        "</article>"
    )


def tiles(items: Iterable[tuple[str, int | str, str]]) -> str:
    return (
        '<div class="lanstage-stats" data-lanstage-live="tiles">'
        + "".join(
            f'<div class="lanstage-card lanstage-stat{cls}"><p class="lanstage-stat__value">'
            f'{esc(value)}</p><p class="lanstage-stat__label">{esc(label)}</p></div>'
            for cls, value, label in items
        )
        + "</div>"
    )


def needs_you(
    incidents: list[Incident], base: str, now: datetime, zone: str, names: Mapping[str, str]
) -> str:
    if not incidents:
        return (
            '<section class="lanstage-card"><h2 class="lanstage-card__title">Nothing needs you'
            '</h2><p class="lanstage-card__desc">Every problem this event had is back.</p>'
            "</section>"
        )
    cards = "".join(incident_card(i, base, now, zone, names) for i in incidents)
    return (
        '<h2 class="lanstage-section-title">Needs you <span class="lanstage-muted">oldest first'
        f'</span></h2><div class="lanstage-grid">{cards}</div>'
    )


def platform_word(check: Check | None, flags: Mapping[str, bool]) -> str:
    """D18 A: one coarse word, the worst of the parts the event uses (admin and every module
    whose `<module>.enabled` flag is not false); names and causes are Stack health's."""
    if check is None:
        return "ok"
    worst = "ok"
    for part in check.parts:
        if flags.get(f"{part.key.removesuffix('-render')}.enabled") is False:
            continue
        if part.status == "down":
            return "down"
        if part.status == "degraded":
            worst = "slow"
    return worst


def event_parts(facts: Mapping[str, Fact], word: str) -> str:
    """The event's own facts, in words, each row leading to the page that fixes it (sheet 02)."""
    screens = [f for s, f in facts.items() if s.startswith("screen:")]
    dark = sum(1 for f in screens if f.kind == "screen_dark")
    stuck = sum(1 for f in screens if f.kind == "screen_stuck")
    said = ", ".join(t for n, t in ((dark, f"{dark} dark"), (stuck, f"{stuck} blank")) if n)
    bot = facts.get("bot")
    storage = facts.get("storage")
    rows = [
        (
            "Screens",
            "down" if dark else "degraded" if stuck else "ok",
            said or "Every screen that checked in shows",
            DEVICES,
            "Open devices",
        ),
        (
            "Discord bot",
            "ok" if bot is None or bot.ok else "down",
            "No word from the bot yet"
            if bot is None
            else "Connected"
            if bot.ok
            else words("bot_offline", "", detail=bot.detail).to_check[0],
            DISCORD,
            "Open bot",
        ),
        (
            "Storage",
            "ok" if storage is None or storage.ok else "degraded",
            "Room to spare" if storage is None else f"{storage.detail} % used",
            "",
            "",
        ),
        (
            "Platform",
            WORD_CHIP[word],
            "Every shared part answers" if word == "ok" else "The platform team is on it",
            "",
            "",
        ),
    ]
    body = "".join(
        f"<tr><td><b>{esc(name)}</b></td><td>"
        + status_chip(chip, {"ok": "OK", "degraded": "Slow", "down": "Down"}[chip], name)
        + f"</td><td>{esc(text)}"
        + (f' · <a class="lanstage-way" href="{esc(href)}">{esc(way)}</a>' if href else "")
        + "</td></tr>"
        for name, chip, text, href, way in rows
    )
    return (
        '<section class="lanstage-card lanstage-card--flush" data-lanstage-live="parts">'
        '<h2 class="lanstage-card__title lanstage-pad">This event\'s parts</h2>'
        '<table class="lanstage-table"><thead><tr><th>Part</th><th>State</th><th>What it says'
        f"</th></tr></thead><tbody>{body}</tbody></table></section>"
    )


def muted_panel(incidents: list[Incident], base: str, zone: str) -> str:
    if not incidents:
        return ""
    rows = "".join(
        f'<li class="lanstage-list__row"><span class="lanstage-list__main">'
        f'<p class="lanstage-list__title">{esc(i.title())}</p><p class="lanstage-list__meta">'
        f"until {time_label(i.muted_until or i.opened_at, zone)}</p></span>"
        f'<span class="lanstage-list__end">{_post(f"{base}/incidents/{i.id}/unmute", "Unmute")}'
        "</span></li>"
        for i in incidents
    )
    return (
        '<section class="lanstage-card lanstage-card--flush"><h2 class="lanstage-card__title '
        f'lanstage-pad">Muted</h2><ul class="lanstage-list">{rows}</ul></section>'
    )


def window_line(in_window: bool, status: str, quiet: bool) -> str:
    if in_window:
        now = "Now: the event is live, so alerts are sent."
    elif status != "live":
        now = f"Now: the event is a {status or 'draft'}, so nothing is sent. Problems still show."
    else:
        # Live by its record but not yet in the engine's list of live events (read every 30 s).
        now = (
            "Now: quiet hours, so nothing is sent. Problems still show."
            if quiet
            else "Now: the event just went live; alerts start within a minute."
        )
    return (
        '<section class="lanstage-card" data-lanstage-live="window">'
        '<h2 class="lanstage-card__title">Alerts are sent while the event is live, outside quiet'
        f' hours</h2><p class="lanstage-card__desc">{esc(now)}</p><p class="lanstage-muted">'
        "Quiet hours come from the run of show.</p></section>"
    )


def history_list(
    incidents: list[Incident], base: str, zone: str, names: Mapping[str, str], more: str
) -> str:
    if not incidents:
        return (
            '<section class="lanstage-card"><h2 class="lanstage-card__title">No incidents yet'
            '</h2><p class="lanstage-card__desc">Problems this event had show here once they are'
            " back.</p></section>"
        )
    rows = "".join(
        f'<a class="lanstage-list__row" href="{base}/incidents/{esc(i.id)}">'
        f'<span class="lanstage-list__icon lanstage-num">{time_label(i.opened_at, zone)}</span>'
        f'<span class="lanstage-list__main"><p class="lanstage-list__title">{esc(i.title())}</p>'
        f'<p class="lanstage-list__meta">{esc(_ago(i, i.closed_at or i.opened_at))}'
        + (f" · acked by {esc(names.get(i.acked_by, 'someone'))}" if i.acked_by else "")
        + ("" if i.told_at else " · not sent: outside the window")
        + f'</p></span><span class="lanstage-list__end">{icon("right")}</span></a>'
        for i in incidents
    )
    foot = (
        f'<div class="lanstage-card__foot"><a class="lanstage-button lanstage-button--secondary"'
        f' href="{esc(more)}">Show older</a></div>'
        if more
        else ""
    )
    return (
        f'<section class="lanstage-card lanstage-card--flush"><div class="lanstage-list">{rows}'
        f"</div>{foot}</section>"
    )


def incident_detail(
    inc: Incident, base: str, now: datetime, zone: str, names: Mapping[str, str], can: set[str]
) -> str:
    """One incident (sheet 03): what still works, what to check, Ack and Mute as `can` allows
    (`ack`, `mute`), and its timeline, newest last."""
    said = words(inc.kind, inc.name, subject=inc.subject, parts=inc.parts, detail=inc.detail)
    href = f"{base}/incidents/{esc(inc.id)}"
    checks = "".join(f"<li>{esc(c)}</li>" for c in said.to_check)
    acts = []
    if inc.closed_at is None and inc.acked_at is None and "ack" in can:
        note = (
            '<label class="lanstage-field"><span class="lanstage-field__label">Note (optional)'
            '</span><input class="lanstage-input" name="note" maxlength="500"></label>'
        )
        acts.append(_post(f"{href}/ack", "Ack", "primary", note))
    if inc.closed_at is None and "mute" in can:
        if inc.muted_until is not None:
            acts.append(_post(f"{href}/unmute", "Unmute"))
        else:
            choices = (*MUTES, END_MUTE) if base == HEALTH else MUTES
            options = "".join(f'<option value="{k}">{esc(v)}</option>' for k, v in choices)
            acts.append(
                _post(
                    f"{href}/mute",
                    "Mute",
                    fields='<label class="lanstage-field"><span class="lanstage-field__label">'
                    f'Mute for</span><select class="lanstage-input" name="for">{options}</select>'
                    "</label>",
                )
            )
    seen = "".join(
        f'<li class="lanstage-list__row"><span class="lanstage-list__icon lanstage-num">'
        f"{time_label(datetime.fromisoformat(str(t.get('at'))), zone)}</span>"
        f'<span class="lanstage-list__main"><p class="lanstage-list__title">'
        f"{esc(SEEN.get(str(t.get('what')), str(t.get('what'))))}</p>"
        + (
            f'<p class="lanstage-list__meta">'
            f"{esc(names.get(str(t['actor_user_id']), 'someone'))}</p>"
            if t.get("actor_user_id")
            else ""
        )
        + "</span></li>"
        for t in inc.timeline
        if t.get("at")
    )
    state = "Back" if inc.closed_at else told_line(inc, zone, names)
    return (
        '<div class="lanstage-band">'
        '<section class="lanstage-card lanstage-incident">'
        f'<p class="lanstage-incident__head">{_badge(inc)}'
        f'<span class="lanstage-muted">{_ago(inc, now)}</span></p>'
        f'<h2 class="lanstage-card__title">{esc(said.title)}</h2>'
        f'<p class="lanstage-card__desc">{esc(said.still_works)}</p>'
        f'<p class="lanstage-muted">{esc(state)}</p>'
        + (f"<h3>What to check</h3><ol>{checks}</ol>" if checks else "")
        + (
            f'<div class="lanstage-card__foot lanstage-incident__actions">{"".join(acts)}</div>'
            if acts
            else ""
        )
        + '</section><section class="lanstage-card lanstage-card--flush">'
        '<h2 class="lanstage-card__title lanstage-pad">What happened</h2>'
        f'<ul class="lanstage-list">{seen}</ul></section></div>'
    )
