"""Health's Now for event crew (sheet 02, and sheet 13's platform band) as HTML: the pill tabs,
the count tiles (a summary line on a phone), the incident cards, the event's own parts, the coarse
platform word, and the band of muted subjects and what fixed itself today. The incident's page and
History are alert_detail_views.py; Alert settings alert_settings_view.py; Stack health
stack_views.py."""

from __future__ import annotations

from collections.abc import Collection, Iterable, Mapping
from dataclasses import dataclass
from datetime import datetime

from lanstage_kit.rights import Session
from lanstage_kit.ui import esc, icon, status_chip, time_label

from .alert_kinds import KINDS, words
from .alert_rules import Fact, Incident, Mute
from .health import Check
from .health_view import DEVICES, DISCORD, MEANS
from .pages import BASE

HEALTH = f"{BASE}/health-view"
STACK = f"{BASE}/stack"
STATE_CHIP = {"down": "down", "slow": "degraded", "keeps_changing": "degraded"}
WORD_CHIP = {"ok": "ok", "slow": "degraded", "down": "down"}
CHIP_WORD = {"ok": "OK", "degraded": "Slow", "down": "Down"}
BOTH = frozenset({"ack", "mute"})
# The parts an event may switch off, by their `<module>.enabled` flag: the event's own rows on Now
# (sheet 02), each with what it means while it runs and the page that fixes it.
MODULE_ROWS = (
    ("pizza", "Food orders", "Orders open and answer", "/pizza/crew", "Open food"),
    (
        "notify",
        "Notifications",
        "Pushes and Discord posts go out",
        "/notify/admin/topics",
        "Open notifications",
    ),
)
GIB = 1024**3


def health_tabs(here: str) -> str:
    """Now · History · Alert settings as pill tabs (sheet 02); a phone says "Alerts"."""
    tabs = (
        (HEALTH, "Now", "now"),
        (f"{HEALTH}/history", "History", "history"),
        (
            f"{HEALTH}/alerts",
            '<span class="lanstage-hide-phone">Alert settings</span>'
            '<span class="lanstage-show-phone">Alerts</span>',
            "alerts",
        ),
    )
    links = "".join(
        f'<a class="lanstage-chip" href="{esc(href)}"'
        + (' aria-current="page"' if key == here else "")
        + f">{label}</a>"
        for href, label, key in tabs
    )
    return f'<nav class="lanstage-chips lanstage-health-tabs" aria-label="Health">{links}</nav>'


def span(seconds: float) -> str:
    """How long, in words a crew reads at a glance: "40 s", "12 min", "3 h"."""
    s = int(seconds)
    if s < 120:
        return f"{s} s"
    minutes = s // 60
    return f"{minutes} min" if minutes < 120 else f"{minutes // 60} h"


def age(inc: Incident, now: datetime) -> str:
    return span(((inc.closed_at or now) - inc.opened_at).total_seconds())


def badge(inc: Incident) -> str:
    state = "keeps_changing" if inc.keeps_changing else inc.state
    label = "Keeps changing" if inc.keeps_changing else KINDS[inc.kind].badge
    return status_chip(STATE_CHIP.get(state, "down"), label, f"{label}: {inc.kind}")


NOT_DELIVERED = "Not delivered: retrying every 5 min"


def told_line(
    inc: Incident, zone: str, names: Mapping[str, str], delivery: str | None = None
) -> tuple[str, str]:
    """(the line, its tone: `ok` acked, `warn` told and not acked or not delivered, `muted`
    otherwise). `delivery` is the incident's on the incidents API (admin.md, Alert delivery)."""
    if inc.muted_until is not None:
        return f"Muted until {time_label(inc.muted_until, zone)}", "muted"
    if inc.acked_at is not None:
        who = names.get(inc.acked_by or "", "someone")
        return f"Acked by {who} at {time_label(inc.acked_at, zone)}", "ok"
    if inc.told_at is None:
        return "Not sent: outside the window", "warn"
    if delivery == "not_delivered":
        return NOT_DELIVERED, "warn"
    return f"Told the crew at {time_label(inc.told_at, zone)} · not acked", "warn"


def meaning(inc: Incident, now: datetime, zone: str) -> str:
    """What the incident means now, in its facts: how long and since when."""
    since = time_label(inc.opened_at, zone)
    long = age(inc, now)
    if inc.kind == "screen_dark":
        return f"No word from it for {long}, since {since}."
    if inc.kind == "screen_stuck":
        return f"Online, drawing nothing for {long}, since {since}."
    if inc.kind == "bot_offline":
        return f"Offline for {long}, since {since}."
    if inc.kind == "storage_nearly_full":
        return f"Over the mark since {since}."
    return f"For {long}, since {since}."


def post(action: str, label: str, cls: str = "secondary", fields: str = "") -> str:
    return (
        f'<form method="post" action="{esc(action)}" class="lanstage-inline-form">{fields}'
        f'<button class="lanstage-button lanstage-button--{cls} lanstage-button--sm" '
        f'type="submit">{esc(label)}</button></form>'
    )


def link_button(href: str, label: str) -> str:
    return (
        f'<a class="lanstage-button lanstage-button--secondary lanstage-button--sm" '
        f'href="{esc(href)}">{esc(label)}</a>'
    )


def check_now(base: str) -> str:
    return (
        f'<a class="lanstage-button lanstage-button--secondary" href="{base}?check=now">'
        f"{icon('refresh')}Check now</a>"
    )


def may_act(session: Session) -> set[str]:
    """Which of Ack and Mute (and Unmute) the session may press: a button without its right only
    answers 403."""
    if session.superadmin:
        return set(BOTH)
    rights = (("ack", "admin.alerts.ack"), ("mute", "admin.alerts.mute"))
    return {word for word, right in rights if session.has(right)}


def incident_card(
    inc: Incident,
    base: str,
    now: datetime,
    zone: str,
    names: Mapping[str, str],
    delivery: Mapping[str, str | None] | None = None,
    can: Collection[str] = BOTH,
) -> str:
    """One problem (sheet 02 callout 3): state and age, title, what it means, what still works,
    who was told or acked it, then Ack · Mute (each for its right, `can`) · Open."""
    said = words(inc.kind, inc.name, subject=inc.subject, parts=inc.parts, detail=inc.detail)
    href = f"{base}/incidents/{inc.id}"
    told, tone = told_line(inc, zone, names, (delivery or {}).get(inc.id))
    actions = [] if inc.acked_at or "ack" not in can else [post(f"{href}/ack", "Ack", "primary")]
    if inc.muted_until is None and "mute" in can:
        actions.append(link_button(f"{href}/mute", "Mute"))
    actions.append(link_button(href, "Open"))
    return (
        f'<article class="lanstage-card lanstage-incident lanstage-incident--{inc.state}">'
        f'<p class="lanstage-incident__head">{badge(inc)}'
        f'<span class="lanstage-muted lanstage-num">{age(inc, now)}</span></p>'
        f'<h3 class="lanstage-card__title"><a href="{esc(href)}">{esc(said.title)}</a></h3>'
        f'<p class="lanstage-card__desc">{esc(meaning(inc, now, zone))}'
        f'<span class="lanstage-hide-phone"> {esc(said.still_works)}</span></p>'
        f'<p class="lanstage-incident__told lanstage-incident__told--{tone}">{esc(told)}</p>'
        f'<div class="lanstage-card__foot lanstage-incident__actions">{"".join(actions)}</div>'
        "</article>"
    )


@dataclass(frozen=True)
class Counts:
    need: int
    muted: int
    fixed: int
    word: str  # the platform's: ok, slow or down


def counts(c: Counts) -> str:
    """Four tiles on a desk; one summary line on a phone (sheet 02 A and B)."""
    platform = {"ok": "ok", "slow": "slow", "down": "down"}[c.word]
    tiles = [
        (" lanstage-stat--down" if c.need else "", c.need, "need you"),
        ("", c.muted, "muted"),
        (" lanstage-stat--ok" if c.fixed else "", c.fixed, "fixed by themselves today"),
        (f" lanstage-stat--{WORD_CHIP[c.word]}", platform, "platform"),
    ]
    boxes = "".join(
        f'<div class="lanstage-card lanstage-stat{cls}"><p class="lanstage-stat__value">'
        f'{esc(value)}</p><p class="lanstage-stat__label">{esc(label)}</p></div>'
        for cls, value, label in tiles
    )
    line = f"{c.need} need you · {c.muted} muted · platform {platform}"
    return (
        '<div data-lanstage-live="tiles">'
        f'<div class="lanstage-stats lanstage-health-tiles lanstage-hide-phone">{boxes}'
        f'</div><p class="lanstage-only-phone lanstage-health-summary">{esc(line)}</p></div>'
    )


def needs_you(
    incidents: list[Incident],
    base: str,
    now: datetime,
    zone: str,
    names: Mapping[str, str],
    delivery: Mapping[str, str | None] | None = None,
    can: Collection[str] = BOTH,
) -> str:
    head = (
        '<h2 class="lanstage-section-title">Needs you <span class="lanstage-muted lanstage-small'
        ' lanstage-hide-phone">oldest first; a change of state never moves a card</span></h2>'
    )
    if not incidents:
        return (
            f'<div data-lanstage-live="needs">{head}<p class="lanstage-muted">Nothing needs you: '
            "every problem this event had is back.</p></div>"
        )
    cards = "".join(incident_card(i, base, now, zone, names, delivery, can) for i in incidents)
    return f'<div data-lanstage-live="needs">{head}<div class="lanstage-grid">{cards}</div></div>'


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


def platform_band(word: str) -> str:
    """Sheet 13 E6: the event's crew get one line at the top while the platform is in trouble."""
    if word == "ok":
        return '<div data-lanstage-live="band"></div>'
    said = "down" if word == "down" else "slow"
    return (
        f'<div data-lanstage-live="band"><p class="lanstage-platform-band '
        f'lanstage-platform-band--{said}" role="{"alert" if said == "down" else "status"}">'
        f"<b>Platform: {said}. The platform team is on it.</b>"
        "<span>Nothing to do here: the shared parts are the platform team's.</span></p></div>"
    )


def _size(used: int, quota: int) -> str:
    mib = 1024**2
    if quota >= GIB:
        # Under a tenth of a GiB would read 0.0, so small use stays in MiB.
        amount = f"{used // mib} MiB" if used < GIB / 10 else f"{used / GIB:.1f}"
        return f"{amount} of {quota / GIB:.0f} GiB used"
    return f"{used // mib} of {quota // mib} MiB used"


def _row(name: str, chip: str, label: str, text: str, href: str = "", way: str = "") -> str:
    link = f'<a class="lanstage-row-way" href="{esc(href)}">{esc(way)} &rsaquo;</a>' if href else ""
    return (
        f'<tr><td class="lanstage-parts__name">{esc(name)}</td><td class="lanstage-parts__chip">'
        + status_chip(chip, label, f"{name}: {label}")
        + f'</td><td class="lanstage-hide-phone">{esc(text)}</td>'
        f'<td class="lanstage-hide-phone lanstage-parts__way">{link}</td></tr>'
    )


def event_parts(
    facts: Mapping[str, Fact],
    word: str,
    flags: Mapping[str, bool],
    check: Check | None,
    storage: tuple[int, int] | None,
) -> str:
    """The event's own parts, one row each for what is on (sheet 02 callout 5): its state, its
    words and the page that fixes it; on a phone the name and the chip."""
    screens = [f for s, f in facts.items() if s.startswith("screen:")]
    dark = sum(1 for f in screens if f.kind == "screen_dark")
    stuck = sum(1 for f in screens if f.kind == "screen_stuck")
    rows = []
    if flags.get("screen.enabled") is not False:
        said = ", ".join(t for n, t in ((dark, f"{dark} dark"), (stuck, f"{stuck} blank")) if n)
        chip = "down" if dark else "degraded" if stuck else "ok"
        label = f"{dark} dark" if dark else f"{stuck} blank" if stuck else "OK"
        text = said or "Every screen that checked in shows"
        rows.append(_row("Screens", chip, label, text, DEVICES, "Open devices"))
    if flags.get("bot.enabled") is not False:
        bot = facts.get("bot")
        if bot is None or bot.ok:
            text, chip = ("No word from the bot yet" if bot is None else "Connected"), "ok"
        else:
            text, chip = words("bot_offline", "", detail=bot.detail).to_check[0], "down"
        rows.append(_row("Discord bot", chip, CHIP_WORD[chip], text, DISCORD, "Open bot"))
    status = {p.key: p.status for p in check.parts} if check else {}
    for module, name, fine, href, way in MODULE_ROWS:
        if flags.get(f"{module}.enabled") is False:
            continue
        chip = status.get(module, "ok")
        text = fine if chip == "ok" else MEANS.get(module, "The platform team is on it.")
        rows.append(_row(name, chip, CHIP_WORD.get(chip, "Down"), text, href, way))
    fact = facts.get("storage")
    chip = "ok" if fact is None or fact.ok else "degraded"
    text = _size(*storage) if storage else "No storage read yet"
    rows.append(_row("Storage", chip, "OK" if chip == "ok" else "Nearly full", text))
    rows.append(
        _row(
            "Platform",
            WORD_CHIP[word],
            CHIP_WORD[WORD_CHIP[word]],
            "Every shared part answers" if word == "ok" else "The platform team is on it",
        )
    )
    return (
        '<section data-lanstage-live="parts"><h2 class="lanstage-section-title">This event\'s '
        'parts</h2><div class="lanstage-card lanstage-card--flush"><table class="lanstage-table '
        'lanstage-parts"><thead class="lanstage-hide-phone"><tr><th>Part</th><th>State</th>'
        f"<th>What it says</th><th></th></tr></thead><tbody>{''.join(rows)}</tbody></table></div>"
        "</section>"
    )


def _panel(title: str, rows: Iterable[str], empty: str) -> str:
    listed = "".join(rows)
    body = (
        f'<ul class="lanstage-plain-list lanstage-panel-rows">{listed}</ul>'
        if listed
        else f'<p class="lanstage-muted">{esc(empty)}</p>'
    )
    return (
        f'<section class="lanstage-card"><h2 class="lanstage-card__title">{title}</h2>{body}'
        "</section>"
    )


def _unmute(action: str) -> str:
    """Frame 02's Unmute: a link in the accent at the row's end, as the parts' ways; a POST."""
    return (
        f'<form method="post" action="{esc(action)}" class="lanstage-inline-form">'
        '<button class="lanstage-row-way" type="submit">Unmute</button></form>'
    )


def muted_and_fixed(
    muted: list[Incident],
    fixed: list[Incident],
    base: str,
    zone: str,
    names: Mapping[str, str],
    mutes: Mapping[str, Mute],
    can: Collection[str] = BOTH,
) -> str:
    """Sheet 02 callout 6: the band under the parts, Muted beside "Fixed by themselves today"."""
    muted_rows = []
    for i in muted:
        mute = mutes.get(i.subject)
        who = names.get(mute.by or "", "") if mute else ""
        note = f'"{mute.note}"' if mute and mute.note else ""
        until = f"until {time_label(i.muted_until or i.opened_at, zone)}"
        meta = " · ".join(x for x in (until, who, note) if x)
        muted_rows.append(
            f'<li class="lanstage-panel-row"><b>{esc(i.name or i.title())}</b>'
            f'<span class="lanstage-muted">{esc(meta)}</span>'
            + (_unmute(f"{base}/incidents/{i.id}/unmute") if "mute" in can else "")
            + "</li>"
        )
    fixed_rows = [
        f'<li class="lanstage-panel-row lanstage-panel-row--time"><span class="lanstage-num">'
        f"{time_label(i.closed_at or i.opened_at, zone)}</span><span>{esc(i.title())}; back "
        f"after {esc(age(i, i.opened_at))}</span></li>"
        for i in fixed
    ]
    return (
        '<div class="lanstage-band" data-lanstage-live="muted">'
        + _panel("Muted", muted_rows, "Nothing is muted.")
        + _panel("Fixed by themselves today", fixed_rows, "Nothing fixed itself today.")
        + "</div>"
    )
