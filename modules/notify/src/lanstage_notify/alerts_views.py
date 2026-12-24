"""The way to alerts (#1558; U4 A, E4 A, E15 A of the App track's plan; drawing ask-390): one card
and our own short question, which only its "Turn on alerts" follows with the browser's. Drawn
hidden: only static/alerts.js knows what this browser can do (https, Discord's own browser, an
iPhone off the home screen, a blocked permission, a token it keeps) and shows the card in the
state that fits, so a page without the script offers nothing that cannot work."""

from __future__ import annotations

import json
from typing import Literal

from lanstage_kit import ui
from lanstage_kit.ui import esc

Where = Literal["now", "news"]
SCRIPT = '<script src="/notify/static/alerts.js" defer></script>'


def card(
    where: Where,
    *,
    event_name: str,
    cap: int,
    quiet: bool,
    signed_in: bool,
    topics: dict[str, str],
) -> str:
    """The card and the question it opens. `quiet`: the event has quiet hours, so the question
    can promise quiet at night. `event_name` and `topics` (each topic's words on the bell page)
    are what the worker shows when a push's details cannot load (E6 A): alerts.js keeps them."""
    return box(where, event_name=event_name, signed_in=signed_in, topics=topics) + sheet(
        event_name=event_name, cap=cap, quiet=quiet
    )


def box(where: Where, *, event_name: str, signed_in: bool, topics: dict[str, str]) -> str:
    """The card alone: Now draws it among its boxes and its question outside them (#1557), where
    live.js's redraw cannot close the question while it is open."""
    title = "Know when plans change" if where == "now" else "Alerts on this device"
    line = "Delays and crew messages, on this phone" if where == "now" else "Off on this device"
    return (
        f'<section class="lanstage-alerts lanstage-alerts--{where}" data-alerts="{where}"'
        f' data-signed-in="{"1" if signed_in else "0"}" data-event="{esc(event_name)}"'
        f' data-topics="{esc(json.dumps(topics, separators=(",", ":")))}" hidden>'
        f'{ui.icon("bell")}<div class="lanstage-alerts__text">'
        f'<h2 class="lanstage-alerts__title" data-alerts-title>{esc(title)}</h2>'
        f'<p class="lanstage-alerts__line" data-alerts-line>{esc(line)}</p></div>'
        '<button class="lanstage-button lanstage-button--primary lanstage-alerts__go"'
        ' type="button" data-alerts-on>Turn on</button>'
        '<button class="lanstage-button lanstage-button--secondary lanstage-alerts__go"'
        ' type="button" data-alerts-copy hidden>Copy link</button>'
        '<button class="lanstage-alerts__later" type="button" data-alerts-later hidden>'
        "Not now</button></section>"
    )


def sheet(*, event_name: str, cap: int, quiet: bool) -> str:
    """Our own question, which the card opens."""
    night = ", and quiet at night" if quiet else ""
    return (
        '<dialog class="lanstage-alerts-sheet" data-alerts-sheet'
        ' aria-labelledby="lanstage-alerts-ask">'
        f'<h2 class="lanstage-alerts-sheet__title" id="lanstage-alerts-ask">'
        f"Get alerts from {esc(event_name or 'this event')}</h2>"
        '<p class="lanstage-alerts-sheet__text">When something moves or is cancelled, and when'
        f" the crew has news. At most {cap} an hour{night}.</p>"
        '<button class="lanstage-button lanstage-button--primary" type="button"'
        " data-alerts-yes>Turn on alerts</button>"
        '<button class="lanstage-button lanstage-button--secondary" type="button"'
        " data-alerts-no>Not now</button></dialog>"
    )
