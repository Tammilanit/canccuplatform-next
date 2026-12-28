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

from .language import say

PATH = "/notify/app"
SCRIPT = '<script src="/notify/static/app.js" defer></script>'
PRIVACY_SCRIPT = '<script src="/notify/static/privacy.js" defer></script>'


def _either(phone: str, pc: str) -> str:
    """Words for a phone and for a PC, already escaped: CSS shows one (the hub's 60rem)."""
    return f'<span class="lanstage-onphone">{phone}</span><span class="lanstage-onpc">{pc}</span>'


def _way(way: str, inner: str, *, shown: bool = False) -> str:
    hidden = "" if shown else " hidden"
    return f'<section class="lanstage-app__way" data-app="{way}"{hidden}>{inner}</section>'


def title() -> str:
    return say("app.title")


def steps(event_name: str, *, alerts: bool) -> str:
    """The iPhone's steps for the home screen (ios-390); the fourth only on the way to alerts,
    which an iPhone allows only to a web page there (E3 A)."""
    opened = say("app.step_open", event=event_name) if event_name else say("app.step_open_event")
    rows = [(say("app.step_share"), "share"), (say("app.step_add"), "download"), (opened, "pulse")]
    if alerts:
        rows.append((say("app.step_alerts"), "bell"))
    items = "".join(
        f'<li class="lanstage-app__step"><span class="lanstage-app__num">{n}</span>'
        f'<span class="lanstage-app__what">{esc(text)}</span>{ui.icon(ico)}</li>'
        for n, (text, ico) in enumerate(rows, start=1)
    )
    return f'<ol class="lanstage-app__steps">{items}</ol>'


def _text(key: str, **values: str) -> str:
    return f'<p class="lanstage-app__text">{esc(say(key, **values))}</p>'


def page(event_name: str, *, alerts: bool) -> str:
    """Add a shortcut, or with `alerts` the way an iPhone that asked for alerts is sent (E3 A)."""
    name = event_name or say("app.the_event")
    if alerts:
        heading, lead = say("app.alerts_title"), say("app.alerts_lead")
    else:
        heading, lead = title(), say("app.lead")
    installed = esc(say("app.installed", event=name)).replace(
        "{place}", _either(esc(say("app.home_screen")), esc(say("app.desktop")))
    )
    ways = (
        _way(
            "prompt",
            _text("app.prompt", event=name)
            + '<button class="lanstage-button lanstage-button--primary lanstage-button--lg"'
            f' type="button" data-app-install>{esc(title())}</button>',
        )
        + _way("ios", steps(event_name, alerts=alerts))
        + _way("installed", f'<p class="lanstage-app__text">{installed}</p>')
        + _way("insecure", _text("app.insecure"))
        + _way(
            "other",
            _text("app.other") + f'<p class="lanstage-app__text"><a href="{PATH}?on=iphone">'
            f"{esc(say('app.iphone_steps'))}</a></p>",
            shown=True,
        )
    )
    return (
        f'<main class="lanstage-app"><h1 class="lanstage-app__title">{esc(heading)}</h1>'
        f'<p class="lanstage-app__lead">{esc(lead)}</p>{ways}</main>'
    )


def offer(event_name: str) -> str:
    """The offer on Now (U5 A): drawn hidden, shown by app.js after alerts are on or on a second
    visit, where the browser can install, online, and never from the shortcut. It has the alerts
    card's look, and never shows beside it."""
    name = event_name or say("app.the_event_lower")
    heading = _either(esc(say("app.offer_phone", event=name)), esc(say("app.offer_pc", event=name)))
    return (
        '<section class="lanstage-alerts lanstage-alerts--now lanstage-appoffer" data-app-offer'
        f' hidden>{ui.icon("download")}<div class="lanstage-alerts__text">'
        f'<h2 class="lanstage-alerts__title">{heading}</h2>'
        f'<p class="lanstage-alerts__line">{esc(say("app.offer_text"))}</p></div>'
        '<a class="lanstage-button lanstage-button--primary lanstage-alerts__go"'
        f' href="{PATH}" data-app-get>{esc(say("app.add"))}</a>'
        '<button class="lanstage-alerts__later" type="button" data-app-later>'
        f"{esc(say('alerts.not_now'))}</button></section>"
    )


def browser_data() -> str:
    """What this browser has given the event, and one button that deletes it (U12 A): drawn
    hidden, privacy.js fills it from what the browser holds and shows it. Privacy's third card
    (#1708, priv-1280): what was given on the left, what the browser keeps and Delete it all on
    the right; one column on a phone."""
    some = esc(say("app.data_some")).replace("{topics}", "<span data-browser-topics></span>")
    return (
        '<section class="lanstage-card lanstage-privacy__card lanstage-browserdata" id="browser"'
        " data-browser-privacy hidden>"
        f'<div class="lanstage-browserdata__given"><h2>{esc(say("news.browser_privacy"))}</h2>'
        f"<p data-browser-none>{esc(say('app.data_none'))}</p>"
        f"<p data-browser-some hidden>{some}</p></div>"
        '<div class="lanstage-browserdata__kept">'
        f'<p class="lanstage-small lanstage-muted">{esc(say("app.data_kept"))}</p>'
        '<button class="lanstage-button lanstage-button--danger" type="button"'
        f" data-browser-delete>{esc(say('app.data_delete'))}</button>"
        '<p class="lanstage-browserdata__done" role="status" data-browser-done hidden>'
        f"{esc(say('app.data_deleted'))}</p></div></section>"
    )
