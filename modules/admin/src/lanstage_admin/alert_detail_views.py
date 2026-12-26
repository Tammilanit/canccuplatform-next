"""One incident (sheet 03 A and B), its Mute sheet (03 C) and History (03 D), as HTML."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from urllib.parse import quote

from lanstage_kit.ui import esc, icon, status_chip, time_label

from .alert_kinds import words
from .alert_rules import Incident
from .alert_views import HEALTH, age, badge, link_button, post, span, told_line
from .fix_views import incident_fixes
from .health_view import DEVICES, DISCORD
from .pages import BASE

MUTES = (("15m", "15 min"), ("1h", "1 hour"), ("until_0600", "Until 06:00"))
END_MUTE = ("event_end", "Until the event ends")
# What the sheet's button says for each choice (frame 03 C: "Mute for 1 hour").
MUTE_SAYS = {
    "15m": "Mute for 15 min",
    "1h": "Mute for 1 hour",
    "until_0600": "Mute until 06:00",
    "event_end": "Mute until the event ends",
}
MUTE_SCRIPT = f'<script src="{BASE}/static/mute-for.js" defer></script>'

# Each timeline entry in words (sheet 03 callout 2): what happened, and what it means.
SEEN = {
    "opened": ("Incident opened", "Confirmed after the kind's wait."),
    "not_sent": ("Not sent: outside the window", "One message goes when the window opens."),
    "told": ("Told the crew", "One message; it changes in place as this does."),
    "reminded": ("Reminded the crew", "Still not acked."),
    "acked": ("Acked", "Reminders stop. The message says who is on it."),
    "muted": ("Muted", "No alerts or reminders for it until the mute ends."),
    "unmuted": ("Mute ended by hand", ""),
    "mute_ended": ("Mute ended", "It is still not back, so it says so at once."),
    "changed": ("Changed", ""),
    "keeps_changing": ("Keeps changing", "Said once; quiet until it holds 5 min."),
    "holds": ("Holds again", ""),
    "joined": ("Joined a larger incident", "One incident speaks for the cause or the zone."),
    "recovered": ("Back", "It holds again; the message says so."),
    # A fix's entries (#1304): each try, a block and a give-up, with what happened in words.
    "fix_ran": ("Auto-fix tried", ""),
    "fix_asked": ("Fix run", ""),
    "fix_blocked": ("Auto-fix waited", ""),
    "fix_gave_up": ("Auto-fix gave up", "No more tries until it is back."),
}
# The page that fixes a subject, as the incident's action band and "What to check" lead there.
WAYS = {"screen_dark": DEVICES, "screen_stuck": DEVICES, "bot_offline": DISCORD}
WAY_WORDS = {DEVICES: "Open devices", DISCORD: "Open bot"}
FILTERS = (
    ("today", "Today", ()),
    ("screens", "Screens", ("screen_dark", "screen_stuck")),
    ("bot", "Bot", ("bot_offline",)),
    ("platform", "Platform", ()),
    ("all", "All", ()),
)
FILTER_KINDS = {key: kinds for key, _, kinds in FILTERS}
KEPT = "Kept for the event's life; who acted shows as long as the person exists (audit references)."


def heading(inc: Incident, now: datetime, zone: str, names: Mapping[str, str]) -> str:
    """The incident's chips and since line, under its title (the page's description)."""
    acked = (
        status_chip("ok", f"Acked by {names.get(inc.acked_by or '', 'someone')}", "Acked")
        if inc.acked_at
        else ""
    )
    back = status_chip("ok", "Back", "It holds again") if inc.closed_at else ""
    # An auto-fix gives up until the subject is back, which closes the incident (frame 07 C).
    gave_up = (
        status_chip("down", "Fix gave up", "No more automatic tries until it is back")
        if inc.closed_at is None and any(t.get("what") == "fix_gave_up" for t in inc.timeline)
        else ""
    )
    since = f"since {time_label(inc.opened_at, zone)} · {age(inc, now)} · {inc.kind}"
    return (
        f'<span class="lanstage-cluster">{badge(inc)}{gave_up}{acked}{back}'
        f"<span>{esc(since)}</span></span>"
    )


def _sentences(*bits: str) -> str:
    """The bits as sentences: one that runs into the next ends with a full stop."""
    found = [b for b in bits if b]
    ended = [b if b.endswith((".", "!", "?", '"')) else f"{b}." for b in found[:-1]]
    return " ".join([*ended, *found[-1:]])


def _timeline(inc: Incident, zone: str, names: Mapping[str, str]) -> str:
    rows = []
    for t in inc.timeline:
        if not t.get("at"):
            continue
        what = str(t.get("what"))
        title, sub = SEEN.get(what, (what, ""))
        who = names.get(str(t.get("actor_user_id") or ""), "")
        if who:
            title = f"{title} by {who}"
        note = f'"{t["note"]}"' if t.get("note") else ""
        sub = _sentences(str(t.get("fix") or ""), sub, note)
        at = datetime.fromisoformat(str(t["at"]))
        rows.append(
            f'<li class="lanstage-timeline__row lanstage-timeline__row--{esc(what)}">'
            f'<span class="lanstage-num lanstage-muted">{time_label(at, zone)}</span>'
            f"<span><b>{esc(title)}</b>"
            + (f'<span class="lanstage-muted">{esc(sub)}</span>' if sub else "")
            + "</span></li>"
        )
    return f'<ol class="lanstage-timeline">{"".join(rows)}</ol>'


def incident_detail(
    inc: Incident,
    base: str,
    now: datetime,
    zone: str,
    names: Mapping[str, str],
    can: set[str],
    delivery: str | None = None,
) -> str:
    """One incident (sheet 03 A, B): the crew's actions as one band, then what happened beside
    what to check and what still works, with the raw check as the grey last line."""
    said = words(inc.kind, inc.name, subject=inc.subject, parts=inc.parts, detail=inc.detail)
    href = f"{base}/incidents/{esc(inc.id)}"
    way = WAYS.get(inc.kind, "")
    acts = []
    if inc.closed_at is None and "mute" in can:
        if inc.muted_until is not None:
            acts.append(post(f"{href}/unmute", "Unmute"))
        else:
            acts.append(link_button(f"{href}/mute", "Mute"))
    if inc.closed_at is None and inc.acked_at is None and "ack" in can:
        acts.append(post(f"{href}/ack", "Ack", "primary"))
    acts.append(incident_fixes(inc, href, can))
    if way:
        acts.append(link_button(way, WAY_WORDS[way]))
    told, tone = told_line(inc, zone, names, delivery)
    checks = "".join(f"<li>{esc(c)}</li>" for c in said.to_check)
    raw = " · ".join(x for x in (inc.subject, inc.kind, inc.detail) if x)
    open_way = (
        f'<p><a class="lanstage-row-way" href="{esc(way)}">{esc(WAY_WORDS[way])} &rsaquo;</a></p>'
        if way
        else ""
    )
    return (
        (f'<div class="lanstage-incident__actions lanstage-incident-band">{"".join(acts)}</div>')
        + '<div class="lanstage-band lanstage-incident-page">'
        '<section class="lanstage-card"><h2 class="lanstage-card__title">What happened</h2>'
        f"{_timeline(inc, zone, names)}"
        f'<p class="lanstage-incident__told lanstage-incident__told--{tone}">'
        f"{esc('Back' if inc.closed_at else told)}</p></section>"
        '<div class="lanstage-stack">'
        '<section class="lanstage-card"><h2 class="lanstage-card__title">What to check</h2>'
        f'<ol class="lanstage-checks">{checks}</ol>{open_way}</section>'
        '<section class="lanstage-card"><h2 class="lanstage-card__title">What still works</h2>'
        f'<p class="lanstage-still">{icon("check")}{esc(said.still_works)}</p>'
        f'<p class="lanstage-raw">Raw: {esc(raw)}</p></section></div></div>'
    )


def mute_sheet(inc: Incident, href: str, until_1h: str, event_end: bool) -> str:
    """Sheet 03 C: one subject, for a set time, never for ever; over the incident's page.
    `until_1h` is when the default (1 hour) ends, in the event's time."""
    choices = (*MUTES, END_MUTE) if event_end else MUTES
    chips = "".join(
        f'<label class="lanstage-chip"><input type="radio" name="for" value="{k}" '
        f'data-lanstage-says="{esc(MUTE_SAYS[k])}"'
        + (" checked" if k == "1h" else "")
        + f">{esc(v)}</label>"
        for k, v in choices
    )
    name = inc.name or inc.title()
    return (
        '<div class="lanstage-sheet-backdrop">'
        f'<form method="post" action="{esc(href)}/mute" class="lanstage-card lanstage-dialog '
        'lanstage-sheet" aria-labelledby="lanstage-mute-title">'
        f'<h2 class="lanstage-card__title" id="lanstage-mute-title">Mute {esc(name)}</h2>'
        '<p class="lanstage-card__desc">No alerts, reminders or fixes for it until then. Health '
        "still shows it.</p>"
        f'<div class="lanstage-chips" role="radiogroup" aria-label="For how long">{chips}</div>'
        '<label class="lanstage-field"><span class="lanstage-field__label">Note for the crew '
        '(optional)</span><input class="lanstage-input" name="note" maxlength="500" '
        'placeholder="PC is being swapped"></label>'
        f'<p class="lanstage-muted lanstage-small">1 hour mutes until {esc(until_1h)} · never for '
        "ever</p>"
        '<div class="lanstage-dialog__actions">'
        '<a class="lanstage-button lanstage-button--secondary"'
        f' href="{esc(href)}">Cancel</a><button class="lanstage-button lanstage-button--primary" '
        f'type="submit">{MUTE_SAYS["1h"]}</button></div></form></div>{MUTE_SCRIPT}'
    )


@dataclass(frozen=True)
class Row:
    inc: Incident
    platform: bool  # one of the platform's: coarse words only (D18)


def _outcome(row: Row) -> str:
    if row.platform:
        return '<span class="lanstage-badge lanstage-badge--plain">Platform</span>'
    if row.inc.closed_at is None:
        return status_chip("down", "Open", "Still not back")
    if row.inc.acked_at:
        return status_chip("ok", "Fixed", "Back after the crew acked it")
    return '<span class="lanstage-badge lanstage-badge--primary">Auto</span>'


def _row(row: Row, now: datetime, zone: str, names: Mapping[str, str]) -> str:
    i = row.inc
    if row.platform:
        title = f"Platform {'down' if i.state == 'down' else 'slow'}"
        meta = f"{age(i, now)} · not yours to fix"
    else:
        title = i.title()
        bits = [age(i, now)]
        if i.acked_by:
            bits.append(f"acked by {names.get(i.acked_by, 'someone')}")
        elif i.closed_at:
            bits.append("back by itself")
        if not i.told_at:
            bits.append("not sent: outside the window")
        meta = " · ".join(bits)
    body = (
        f'<span class="lanstage-history__time lanstage-num">{time_label(i.opened_at, zone)}</span>'
        f'<span class="lanstage-list__main"><p class="lanstage-list__title">{esc(title)}</p>'
        f'<p class="lanstage-list__meta">{esc(meta)}</p></span>'
        f'<span class="lanstage-list__end">{_outcome(row)}</span>'
    )
    if row.platform:
        return f'<div class="lanstage-list__row">{body}</div>'
    return f'<a class="lanstage-list__row" href="{HEALTH}/incidents/{esc(i.id)}">{body}</a>'


def history_list(
    rows: list[Row], shown: str, now: datetime, zone: str, names: Mapping[str, str], more: str
) -> str:
    """Sheet 03 D: filter chips, the day's summary line, one row per incident with its outcome,
    and how long it is kept."""
    chips = "".join(
        f'<a class="lanstage-chip" href="{HEALTH}/history?show={key}"'
        + (' aria-current="true"' if key == shown else "")
        + f">{label}</a>"
        for key, label, _ in FILTERS
    )
    if rows:
        longest = span(
            max(((r.inc.closed_at or now) - r.inc.opened_at).total_seconds() for r in rows)
        )
        n = len(rows)
        when = " today" if shown == "today" else ""
        summary = f"{n} incident{'s' if n != 1 else ''}{when} · longest {longest}"
        listed = "".join(_row(r, now, zone, names) for r in rows)
        body = (
            '<div class="lanstage-card lanstage-card--flush">'
            f'<div class="lanstage-list">{listed}</div></div>'
        )
    else:
        summary = "No incidents" + (" today" if shown == "today" else "")
        body = ""
    older = (
        f'<p><a class="lanstage-button lanstage-button--secondary" href="{esc(more)}">'
        "Show older</a></p>"
        if more
        else ""
    )
    return (
        f'<nav class="lanstage-chips lanstage-history-filters" aria-label="Show">{chips}</nav>'
        f'<p class="lanstage-muted lanstage-history-summary">{esc(summary)}</p>{body}{older}'
        f'<p class="lanstage-muted lanstage-small lanstage-history-kept">{esc(KEPT)}</p>'
    )


def older_link(shown: str, last: Incident | None) -> str:
    if last is None:
        return ""
    before = quote(last.opened_at.isoformat())
    return f"{HEALTH}/history?show={shown}&before={before}&before_id={quote(last.id)}"
