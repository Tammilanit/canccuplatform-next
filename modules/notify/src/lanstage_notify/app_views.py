"""The app on the phone (#1559; U5 A, E3 A, E15 A, U12 A of the App track's plan; drawings
ios-390 and more-390): Add a shortcut with each way to it, the offer on Now, and what this browser
has given the event on Privacy. HTML only, every state drawn: only the browser knows whether it
can install, is an iPhone, runs from the shortcut, is on https or holds alerts, so static/app.js
and static/privacy.js show the part that fits. Without a script the page shows the way that
needs none, the browser's own menu.

A visitor reads "shortcut", never "app" (#1582; the product owner, 2026-12-25): it is the event's
web page, not an app from a store. Only the browser's own menu names keep the word. Where a phone
and a PC differ (home screen or desktop), both are drawn and the hub's PC width picks one
(notify.css, `lanstage-onphone`, `lanstage-onpc`)."""

from __future__ import annotations

from lanstage_kit import ui
from lanstage_kit.ui import esc

PATH = "/notify/app"
SCRIPT = '<script src="/notify/static/app.js" defer></script>'
PRIVACY_SCRIPT = '<script src="/notify/static/privacy.js" defer></script>'
TITLE = "Add a shortcut"


def _either(phone: str, pc: str) -> str:
    """Words for a phone and for a PC, already escaped: CSS shows one (the hub's 60rem)."""
    return f'<span class="lanstage-onphone">{phone}</span><span class="lanstage-onpc">{pc}</span>'


def _way(way: str, inner: str, *, shown: bool = False) -> str:
    hidden = "" if shown else " hidden"
    return f'<section class="lanstage-app__way" data-app="{way}"{hidden}>{inner}</section>'


def steps(event_name: str, *, alerts: bool) -> str:
    """The iPhone's steps for the home screen (ios-390); the fourth only on the way to alerts,
    which an iPhone allows only to a web page there (E3 A)."""
    rows = [
        ("Tap Share at the bottom of Safari", "share"),
        ("Choose Add to Home Screen", "download"),
        (f"Open {event_name or 'the event'} from your home screen", "pulse"),
    ]
    if alerts:
        rows.append(("Tap Turn on alerts", "bell"))
    items = "".join(
        f'<li class="lanstage-app__step"><span class="lanstage-app__num">{n}</span>'
        f'<span class="lanstage-app__what">{esc(text)}</span>{ui.icon(ico)}</li>'
        for n, (text, ico) in enumerate(rows, start=1)
    )
    return f'<ol class="lanstage-app__steps">{items}</ol>'


def page(event_name: str, *, alerts: bool) -> str:
    """Add a shortcut, or with `alerts` the way an iPhone that asked for alerts is sent (E3 A)."""
    name = event_name or "The event"
    if alerts:
        title, lead = (
            "Alerts on an iPhone",
            "An iPhone shows alerts only from a web page on the home screen. It takes about ten"
            " seconds.",
        )
    else:
        title, lead = (
            TITLE,
            "This is a web page, not an app from a store. A shortcut opens it in one tap, and"
            " Now, Schedule and the news open without a network too.",
        )
    ways = (
        _way(
            "prompt",
            f'<p class="lanstage-app__text">Your browser puts {esc(name)} on your home screen or'
            " desktop.</p>"
            '<button class="lanstage-button lanstage-button--primary lanstage-button--lg"'
            f' type="button" data-app-install>{TITLE}</button>',
        )
        + _way("ios", steps(event_name, alerts=alerts))
        + _way(
            "installed",
            f'<p class="lanstage-app__text">You have the shortcut. Open {esc(name)} from your'
            f" {_either('home screen', 'desktop')}.</p>",
        )
        + _way(
            "insecure",
            '<p class="lanstage-app__text">A shortcut needs the event\'s secure address (https),'
            " which this address is not yet. Until then the pages work here in the browser.</p>",
        )
        + _way(
            "other",
            '<p class="lanstage-app__text">Open your browser\'s menu and choose Install app or'
            ' Add to Home screen.</p><p class="lanstage-app__text"><a href="'
            f'{PATH}?on=iphone">The steps for an iPhone</a></p>',
            shown=True,
        )
    )
    return (
        f'<main class="lanstage-app"><h1 class="lanstage-app__title">{esc(title)}</h1>'
        f'<p class="lanstage-app__lead">{esc(lead)}</p>{ways}</main>'
    )


def offer(event_name: str) -> str:
    """The offer on Now (U5 A): drawn hidden, shown by app.js after alerts are on or on a second
    visit, where the browser can install, online, and never from the shortcut. It has the alerts
    card's look, and never shows beside it."""
    name = esc(event_name or "the event")
    title = _either(f"Add {name} to your home screen", f"Add {name} to your desktop")
    return (
        '<section class="lanstage-alerts lanstage-alerts--now lanstage-appoffer" data-app-offer'
        f' hidden>{ui.icon("download")}<div class="lanstage-alerts__text">'
        f'<h2 class="lanstage-alerts__title">{title}</h2>'
        '<p class="lanstage-alerts__line">A shortcut to this web page. It opens without a network'
        " too.</p></div>"
        '<a class="lanstage-button lanstage-button--primary lanstage-alerts__go"'
        f' href="{PATH}" data-app-get>Add</a>'
        '<button class="lanstage-alerts__later" type="button" data-app-later>Not now</button>'
        "</section>"
    )


def browser_data() -> str:
    """What this browser has given the event, and one button that deletes it (U12 A): drawn
    hidden, privacy.js fills it from what the browser holds and shows it."""
    return (
        '<section class="lanstage-privacy__part lanstage-browserdata" id="browser"'
        " data-browser-privacy hidden>"
        "<h2>What this browser has given us</h2>"
        "<p data-browser-none>Nothing: alerts are off in this browser, so the event keeps"
        " nothing from it.</p>"
        "<p data-browser-some hidden>Alerts are on here. The event keeps this browser's push"
        " address, which only its push service can use, and your switches:"
        " <span data-browser-topics></span>.</p>"
        '<p class="lanstage-small lanstage-muted">This browser itself keeps the key to its'
        " alerts, which news you have read, and copies of Now, the schedule and the news to read"
        " without a network. Signing out deletes them too.</p>"
        '<button class="lanstage-button lanstage-button--danger" type="button"'
        " data-browser-delete>Delete it all</button>"
        '<p class="lanstage-browserdata__done" role="status" data-browser-done hidden>Deleted.'
        " This browser has given us nothing.</p></section>"
    )
