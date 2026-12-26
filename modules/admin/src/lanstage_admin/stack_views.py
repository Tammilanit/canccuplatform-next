"""The superadmin's Stack health (plan-stack-health) as HTML: the summary line, the platform's
incidents, every part as a card by name (the rest, all ok, on one dashed line), on a phone a
list, the "Alerts on until …" row and its dialog. Logs, restarts and the day's fixes are the fixes
ticket's; the band keeps their room, as it keeps step 14's."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import date, datetime, timedelta

from lanstage_kit.ui import day_label, esc, icon, status_chip

from .alert_rules import Incident
from .alert_views import STACK, incident_card
from .health import Check, Part
from .health_view import DOES, HEALTH_TIPS, OTHER_TIP, says
from .pages import HEALTH_WORDS, part_name

CARDS = 6  # parts drawn as cards before the rest, all ok, share one line (plan-stack-health A)


def summary(check: Check | None, live: int, until: str | None) -> str:
    """ "14 parts · 13 ok · 1 slow · all on v0.8.0 · no event live · alerts off". Its alerts word
    is the switch's ("alerts on until Tue 17 Nov"), so the two never disagree; that live events
    send is the live count beside it, and the switch's line."""
    bits = []
    if check is not None:
        c = check.counts()
        bits.append(f"{len(check.parts)} parts")
        bits += [
            f"{c[k]} {w}" for k, w in (("ok", "ok"), ("degraded", "slow"), ("down", "down")) if c[k]
        ]
        versions = {p.version for p in check.parts if p.version}
        if len(versions) == 1:
            bits.append(f"all on {next(iter(versions))}")
        elif versions:
            bits.append(f"{len(versions)} versions")
    bits.append("no event live" if live == 0 else f"{live} event{'s' if live > 1 else ''} live")
    bits.append(f"alerts on until {day_label(until, 'UTC')}" if until else "alerts off")
    return f'<span data-lanstage-live="last-check">{esc(" · ".join(bits))}</span>'


def platform_incidents(
    incidents: list[Incident],
    now: datetime,
    names: Mapping[str, str],
    delivery: Mapping[str, str | None] | None = None,
) -> str:
    cards = "".join(incident_card(i, STACK, now, "UTC", names, delivery) for i in incidents)
    body = (
        f'<div class="lanstage-grid">{cards}</div>'
        if cards
        else '<p class="lanstage-muted">No platform incident is open.</p>'
    )
    return (
        '<section data-lanstage-live="needs"><h2 class="lanstage-section-title">Platform '
        f"incidents</h2>{body}</section>"
    )


def _card(p: Part, zone: str, acts: str = "") -> str:
    # A part with no answer says so once, in its words with since when; the facts leave it out.
    answer = "" if p.answer_ms is None else f"answers in {p.answer_ms} ms"
    facts = " · ".join(x for x in (p.version, answer) if x)
    said, way = says(p, zone)
    return (
        f'<article class="lanstage-card lanstage-part lanstage-part--{esc(p.status)}">'
        f'<p class="lanstage-incident__head"><b>{esc(part_name(p.key))}</b>'
        + status_chip(
            p.status, HEALTH_WORDS.get(p.status, p.status), HEALTH_TIPS.get(p.status, OTHER_TIP)
        )
        + "</p>"
        + (f'<p class="lanstage-card__desc">{esc(DOES[p.key])}</p>' if p.key in DOES else "")
        + (f'<p class="lanstage-muted lanstage-small">{esc(facts)}</p>' if facts else "")
        + (f'<p class="lanstage-small">{said}</p>' if said else "")
        + (f'<div class="lanstage-part__way">{way}</div>' if way else "")
        + acts
        + "</article>"
    )


def parts(check: Check | None, zone: str = "UTC", acts: Mapping[str, str] | None = None) -> str:
    """Every part by name: trouble shows on its card and never moves it (plan-stack-health)."""
    if check is None:
        return (
            '<section data-lanstage-live="parts"><h2 class="lanstage-section-title">Parts</h2>'
            '<p class="lanstage-muted">The first check is running.</p></section>'
        )
    ordered = sorted(check.parts, key=lambda p: part_name(p.key).lower())
    carded = [p for n, p in enumerate(ordered) if n < CARDS or p.status != "ok"]
    rest = [p for p in ordered if p not in carded]
    line = (
        f'<p class="lanstage-more-parts">{len(rest)} more parts, all ok: '
        f"{esc(', '.join(part_name(p.key) for p in rest))}</p>"
        if rest
        else ""
    )
    rows = "".join(
        f'<li class="lanstage-list__row"><span class="lanstage-list__main">'
        f'{esc(part_name(p.key))}</span><span class="lanstage-list__end">'
        + status_chip(
            p.status, HEALTH_WORDS.get(p.status, p.status), HEALTH_TIPS.get(p.status, OTHER_TIP)
        )
        + "</span></li>"
        for p in sorted(ordered, key=lambda p: (p.status == "ok", part_name(p.key).lower()))
    )
    return (
        '<section data-lanstage-live="parts"><h2 class="lanstage-section-title">Parts '
        '<span class="lanstage-muted lanstage-small lanstage-hide-phone">by name; trouble shows '
        "on the card, never moves it</span></h2>"
        f'<div class="lanstage-hide-phone"><div class="lanstage-grid">'
        f"{''.join(_card(p, zone, (acts or {}).get(p.key, '')) for p in carded)}</div>{line}</div>"
        f'<ul class="lanstage-list lanstage-only-phone">{rows}</ul></section>'
    )


def alerts_row(until: str | None, live: int) -> str:
    """The switch, for development phases: off unless set; set, it names the day it ends."""
    on = bool(until)
    state = f"until {day_label(until, 'UTC')}" if until else "Off"
    if on:
        said = "Sent until the end of that day, and while an event is live."
    elif live:
        said = f"Sent while an event is live: {live} {'is' if live == 1 else 'are'} live now."
    else:
        said = "Sent while an event is live. No event is live now."
    return (
        # Its own row: alone in a band it stopped at two thirds of the page (#1591).
        '<div data-lanstage-live="band"><section class="lanstage-card">'
        '<h2 class="lanstage-card__title lanstage-hide-phone">Platform alerts</h2>'
        f'<a class="lanstage-switch-row" href="{STACK}/alerts" role="switch" '
        f'aria-checked="{"true" if on else "false"}"><span class="lanstage-switch-look'
        f'{" lanstage-switch-look--on" if on else ""}" aria-hidden="true"></span>'
        f'<span>Alerts on until …</span><span class="lanstage-muted">{esc(state)}</span></a>'
        f'<p class="lanstage-muted lanstage-small">{esc(said)}</p></section></div>'
    )


def alerts_dialog(today: date, until: str | None, not_sent: list[Incident]) -> str:
    """plan-stack-health B: a day at most 14 days ahead, by chip or date; it ends by itself and
    is audited. Open incidents not sent say what turning it on sends. The date field shows the
    day it ends: the day set, else the picked chip's (7 days); health.js keeps it on the chip
    picked, and `alerts_until_shown` lets a chip picked without the script win (until_choice)."""
    shown = until or (today + timedelta(days=7)).isoformat()
    ends = f"{day_label(shown, 'UTC')}, end of day"
    days = [(today + timedelta(days=n)).isoformat() for n in (1, 3, 7, 14)]
    chips = "".join(
        f'<label class="lanstage-chip"><input type="radio" name="alerts_until" value="{day}"'
        + (" checked" if day == shown else "")
        + f">{label}</label>"
        for day, label in zip(days, ("Tomorrow", "3 days", "7 days", "14 days"), strict=True)
    )
    waiting = ""
    if not_sent:
        n = len(not_sent)
        listed = "; ".join(i.title() for i in not_sent[:3])
        waiting = (
            f'<div class="lanstage-window"><div><p class="lanstage-window__title">{n} incident'
            f"{'s are' if n > 1 else ' is'} open and {'were' if n > 1 else 'was'} not sent</p>"
            f"<p>{esc(listed)}: one message goes when you turn this on.</p></div></div>"
        )
    off = (
        '<button class="lanstage-button lanstage-button--secondary" type="submit" '
        'name="off" value="1" formnovalidate>Turn off</button>'
        if until
        else ""
    )
    return (
        '<div class="lanstage-sheet-backdrop">'
        f'<form method="post" action="{STACK}/alerts" class="lanstage-card lanstage-dialog '
        'lanstage-sheet" aria-labelledby="lanstage-until-title">'
        '<h2 class="lanstage-card__title" id="lanstage-until-title">Alerts on until …</h2>'
        '<p class="lanstage-card__desc">Platform alerts are sent until the end of the day you '
        "pick, even with no event live. Then this turns off by itself.</p>"
        '<div class="lanstage-field"><p class="lanstage-field__label" id="lanstage-until-chips">'
        'Until</p><div class="lanstage-chips" role="radiogroup" '
        f'aria-labelledby="lanstage-until-chips">{chips}</div></div>'
        # The day in the product's words over the browser's own picker (alerts-until.js shows
        # it; without the script the plain date field stays).
        '<div class="lanstage-field lanstage-day-pick"><label class="lanstage-field__label" '
        'for="lanstage-until-day">Or a day</label><span class="lanstage-day-pick__box">'
        '<input class="lanstage-input" id="lanstage-until-day" type="date" '
        f'name="alerts_until_day" value="{shown}" min="{today.isoformat()}"'
        f' max="{(today + timedelta(days=14)).isoformat()}">'
        '<span class="lanstage-input lanstage-day-pick__shown" aria-hidden="true" hidden>'
        f"<span data-lanstage-day-shown>{esc(ends)}</span>{icon('calendar')}</span></span>"
        '<p class="lanstage-field__hint lanstage-muted lanstage-small">At most 14 days ahead.'
        f'</p></div><input type="hidden" name="alerts_until_shown" value="{shown}">{waiting}'
        '<p class="lanstage-muted lanstage-small">Saved to the audit log with your name and the '
        "day it ends.</p>"
        '<div class="lanstage-dialog__actions">'
        '<a class="lanstage-button lanstage-button--secondary"'
        f' href="{STACK}">Cancel</a>{off}<button class="lanstage-button lanstage-button--primary" '
        'type="submit">Turn on</button></div></form></div>'
    )
