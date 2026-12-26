""" "Before the doors open" on the control center and the crew desk (#1599; the hardening plan's
L1 and U4, drawings ready-1280, ready-390 and golive-390): while the event is a draft, what is
left, worst first, each in one sentence with why it matters and one button to its fix; what is
ready folded into one row that opens; one calm line when everything is ready. Going live with
things left asks once, naming them; it never blocks and asks for no reason.

A row shows only to whoever holds its part's `read_right`, its button only to who holds the fix's
right. Everything works without JavaScript: the fold is a `<details>`, going live a form.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime

from lanstage_kit.readiness import ReadinessCheck
from lanstage_kit.rights import Session
from lanstage_kit.ui import esc, icon

from .pages import BASE
from .ready_reads import READY_PARTS, Readiness

GO_LIVE = f"{BASE}/go-live"
LIFECYCLE = "tenants.lifecycle.write"
NAMED = 6
WORDS = ("no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten")
TONES = {"serious": ("down", "Serious"), "minor": ("late", "Minor")}


def _word(n: int) -> str:
    return WORDS[n] if n < len(WORDS) else str(n)


def _things(n: int) -> str:
    return f"{n} thing{'' if n == 1 else 's'}"


def visible(session: Session, readiness: Readiness) -> list[ReadinessCheck]:
    return [c for c in readiness.checks if session.has(c.read_right)]


def _dot(check: ReadinessCheck) -> str:
    tone, label = TONES[check.severity]
    return (
        f'<span class="lanstage-dot lanstage-dot--{tone}" role="img" aria-label="{label}"></span>'
    )


def _row(session: Session, check: ReadinessCheck) -> str:
    fix = check.fix
    button = (
        f'<a class="lanstage-button lanstage-button--secondary lanstage-ready__fix"'
        f' href="{esc(fix.href)}">{esc(fix.label)}</a>'
        if session.has(fix.right)
        else ""
    )
    why = f'<p class="lanstage-list__meta">{esc(check.why)}</p>' if check.why else ""
    return (
        f'<li class="lanstage-list__row lanstage-ready__row" data-check="{esc(check.id)}">'
        f'{_dot(check)}<span class="lanstage-list__main">'
        f'<p class="lanstage-list__title">{esc(check.text)}</p>{why}</span>{button}</li>'
    )


def _names(names: Sequence[str]) -> str:
    shown = list(names[:NAMED])
    rest = len(names) - len(shown)
    if rest:
        line = f"{', '.join(shown)} and {_word(rest)} more"
    elif len(shown) > 1:
        line = f"{', '.join(shown[:-1])} and {shown[-1]}"
    else:
        line = "".join(shown)
    return line[:1].upper() + line[1:]


def _folded(done: Sequence[ReadinessCheck]) -> str:
    names = [c.name for c in done]
    are = "is" if len(done) == 1 else "are"
    count = f"{len(done)} thing{'' if len(done) == 1 else 's'} {are} ready"
    each = "".join(f"<li>{esc(n[:1].upper() + n[1:])}</li>" for n in names)
    return (
        '<li class="lanstage-ready__done"><details><summary class="lanstage-list__row">'
        f'<span class="lanstage-ready__ok">{icon("check-circle")}</span>'
        f'<span class="lanstage-list__main"><p class="lanstage-list__title">{count}</p>'
        f'<p class="lanstage-list__meta">{esc(_names(names))}</p></span></summary>'
        f'<ul class="lanstage-ready__names">{each}</ul></details></li>'
    )


def _quiet(readiness: Readiness) -> str:
    said = [f"{READY_PARTS[p]} (switched off)" for p in readiness.off]
    said += [f"{READY_PARTS[p]} (no answer)" for p in readiness.unanswered]
    if not said:
        return ""
    return f'<p class="lanstage-muted lanstage-small">Not checked: {esc(", ".join(said))}.</p>'


def ready_section(session: Session, readiness: Readiness) -> str:
    shown = visible(session, readiness)
    quiet = _quiet(readiness)
    if not shown:
        return ""
    left = [c for c in Readiness(tuple(shown)).left()]
    done = [c for c in shown if c.ready]
    if not left:
        return (
            '<section class="lanstage-ready" aria-label="Before the doors open">'
            '<p class="lanstage-card lanstage-ready__calm">'
            f'<span class="lanstage-ready__ok">{icon("check-circle")}</span>'
            "Everything is ready for the doors.</p>"
            f"{quiet}</section>"
        )
    rows = "".join(_row(session, c) for c in left) + (_folded(done) if done else "")
    return (
        '<section class="lanstage-ready" aria-labelledby="home-ready">'
        '<div class="lanstage-section-head">'
        '<h2 class="lanstage-card__title" id="home-ready">Before the doors open</h2>'
        f'<span class="lanstage-muted">{len(done)} of {len(shown)} ready</span></div>'
        f'<progress class="lanstage-ready__bar" max="{len(shown)}" value="{len(done)}">'
        f"{len(done)} of {len(shown)}</progress>"
        '<div class="lanstage-card lanstage-card--flush">'
        f'<ul class="lanstage-list lanstage-ready__list">{rows}</ul></div>{quiet}</section>'
    )


def go_live_button(session: Session) -> str:
    """The head's Go live, for whoever may move the event's status (the event-admin role)."""
    if not session.has(LIFECYCLE):
        return ""
    return (
        f'<form method="post" action="{GO_LIVE}" class="lanstage-ready__go">'
        '<button class="lanstage-button lanstage-button--primary" type="submit">Go live</button>'
        "</form>"
    )


def doors_line(starts_at: object, now: datetime) -> str:
    """ "Doors open in 18 h", from the event's start; nothing once it is past or unset."""
    try:
        doors = datetime.fromisoformat(str(starts_at))
    except ValueError:
        return ""
    minutes = int((doors - now).total_seconds() // 60)
    if minutes < 0:
        return ""
    if minutes < 60:
        span = f"{minutes} min"
    elif minutes < 48 * 60:
        span = f"{minutes // 60} h"
    else:
        span = f"{minutes // (24 * 60)} days"
    return f'<p class="lanstage-muted lanstage-ready__doors">Doors open in {span}</p>'


def go_live_question(session: Session, readiness: Readiness) -> str:
    """Asked once, on the page, before going live with things left: names them, and offers
    "Go live anyway" and "Not yet". It names every thing left, also those whose part the
    person cannot open, since going live is the event's whole."""
    left = readiness.left()
    if not left or not session.has(LIFECYCLE):
        return ""
    items = "".join(
        f'<li class="lanstage-ready__asked">{_dot(c)}<span>{esc(c.text)}</span></li>' for c in left
    )
    return (
        '<section class="lanstage-card lanstage-ready__ask" role="alert"'
        ' aria-labelledby="go-live-ask">'
        f'<h2 class="lanstage-card__title" id="go-live-ask">Go live with {_things(len(left))}'
        " left?</h2>"
        f'<ul class="lanstage-ready__asklist">{items}</ul>'
        '<p class="lanstage-muted">You can fix them while the event is on.</p>'
        f'<form method="post" action="{GO_LIVE}" class="lanstage-ready__answer">'
        '<input type="hidden" name="anyway" value="1">'
        '<button class="lanstage-button lanstage-button--primary" type="submit">'
        "Go live anyway</button>"
        f'<a class="lanstage-button lanstage-button--secondary" href="{BASE}/">Not yet</a>'
        "</form></section>"
    )
