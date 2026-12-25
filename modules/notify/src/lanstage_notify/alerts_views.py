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

from .language import say

Where = Literal["now", "news"]
SCRIPT = '<script src="/notify/static/alerts.js" defer></script>'
STATES = ("insecure", "inapp", "ios", "unsupported", "blocked", "failed")
"""What alerts.js says in each state it finds (alerts.<state>, alerts.<state>_text)."""


def _said() -> str:
    """alerts.js's words in the page's language, and the worker's when a push's details cannot
    load (sw.js): alerts.js keeps them for it."""
    words: dict[str, object] = {k: [say(f"alerts.{k}"), say(f"alerts.{k}_text")] for k in STATES}
    words |= {
        "news": say("news.title"),
        "news_for_you": say("alerts.news_for_you"),
        "topic_news": say("alerts.topic_news", topic="{topic}"),
    }
    return esc(json.dumps(words, ensure_ascii=False, separators=(",", ":")))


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
    title = say("alerts.now" if where == "now" else "alerts.news")
    line = say("alerts.now_text" if where == "now" else "alerts.news_text")
    return (
        f'<section class="lanstage-alerts lanstage-alerts--{where}" data-alerts="{where}"'
        f' data-signed-in="{"1" if signed_in else "0"}" data-event="{esc(event_name)}"'
        f' data-topics="{esc(json.dumps(topics, separators=(",", ":")))}"'
        f' data-say="{_said()}" hidden>'
        f'{ui.icon("bell")}<div class="lanstage-alerts__text">'
        f'<h2 class="lanstage-alerts__title" data-alerts-title>{esc(title)}</h2>'
        f'<p class="lanstage-alerts__line" data-alerts-line>{esc(line)}</p></div>'
        '<button class="lanstage-button lanstage-button--primary lanstage-alerts__go"'
        f' type="button" data-alerts-on>{esc(say("alerts.turn_on"))}</button>'
        '<button class="lanstage-button lanstage-button--secondary lanstage-alerts__go"'
        f' type="button" data-alerts-copy hidden>{esc(say("alerts.copy"))}</button>'
        '<button class="lanstage-alerts__later" type="button" data-alerts-later hidden>'
        f"{esc(say('alerts.not_now'))}</button></section>"
    )


def sheet(*, event_name: str, cap: int, quiet: bool) -> str:
    """Our own question, which the card opens."""
    text = say("alerts.ask_text_quiet" if quiet else "alerts.ask_text", n=cap)
    title = say("alerts.ask", event=event_name) if event_name else say("alerts.ask_this_event")
    return (
        '<dialog class="lanstage-alerts-sheet" data-alerts-sheet'
        ' aria-labelledby="lanstage-alerts-ask">'
        f'<h2 class="lanstage-alerts-sheet__title" id="lanstage-alerts-ask">{esc(title)}</h2>'
        f'<p class="lanstage-alerts-sheet__text">{esc(text)}</p>'
        '<button class="lanstage-button lanstage-button--primary" type="button"'
        f" data-alerts-yes>{esc(say('alerts.yes'))}</button>"
        '<button class="lanstage-button lanstage-button--secondary" type="button"'
        f" data-alerts-no>{esc(say('alerts.not_now'))}</button></dialog>"
    )
