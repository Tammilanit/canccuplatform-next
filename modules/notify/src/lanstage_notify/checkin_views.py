"""What each step of checking in says (docs/design/mockups.html, sheet 7; #441): one card with an
icon, a title, one or two sentences and the next step, under the event's poster. HTML only; the
routes in checkin_page pick the step."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from lanstage_kit import ui

from . import language
from .engine import parse_time
from .language import clock, say

BUTTON = "lanstage-button lanstage-button--primary lanstage-button--lg lanstage-button--block"
SCRIPT = '<script src="/notify/static/check-in.js" defer></script>'


def optional() -> str:
    return f'<p class="lanstage-small lanstage-muted">{ui.esc(say("checkin.optional"))}</p>'


def card(ico: str, title: str, text: str, action: str = "", foot: str | None = None) -> str:
    foot = optional() if foot is None else foot
    return (
        f'<span class="lanstage-task__icon">{ui.icon(ico)}</span><h1>{ui.esc(title)}</h1>'
        f"<p>{ui.esc(text)}</p>{action}{foot}"
    )


def discord_form(back: str, label: str) -> str:
    """Straight to Discord through admin's sign-in, which comes back to `back` (a path here)."""
    return (
        '<form method="post" action="/admin/sign-in">'
        f'<input type="hidden" name="next" value="{ui.esc(back)}">'
        f'<button class="{BUTTON}">{ui.esc(label)}</button></form>'
    )


def sign_in(back: str, cancelled: bool) -> str:
    if cancelled:
        return card(
            "alert",
            say("checkin.cancelled"),
            say("checkin.cancelled_text"),
            discord_form(back, say("checkin.discord_again")),
        )
    return card(
        "pin",
        say("checkin.title"),
        say("checkin.sign_in_text"),
        discord_form(back, say("checkin.discord")),
    )


def ready(user_name: str, purpose: str, code: str) -> str:
    form = (
        '<form method="post" action="/notify/check-in">'
        f'<input type="hidden" name="p" value="{ui.esc(purpose)}">'
        f'<input type="hidden" name="c" value="{ui.esc(code)}">'
        f'<button class="{BUTTON}">{ui.icon("check")}{ui.esc(say("checkin.title"))}</button>'
        "</form>"
    )
    text = say("checkin.ready_text", name=user_name)
    return card("pin", say("checkin.title"), text, form) + unreachable()


def _again(retry: str) -> str:
    return (
        f'<a class="{BUTTON}" href="{ui.esc(retry)}">{ui.icon("refresh")}'
        f"{ui.esc(say('door.again'))}</a>"
    )


def unreachable(retry: str = "") -> str:
    """The card check-in.js shows when the tap never reaches the event (the phone is offline)."""
    inner = card("alert", say("checkin.failed"), say("checkin.unreachable_text"), _again(retry))
    return f"<template data-lanstage-unreachable>{inner}</template>{SCRIPT}"


def failed(retry: str) -> str:
    """The event answered, but could not check anyone in."""
    return card("alert", say("checkin.failed"), say("checkin.failed_text"), _again(retry))


def not_open(starts: datetime, time_zone: str) -> str:
    local = ui.local_time(starts, time_zone)
    on = language.day(local, time_zone)
    text = say("checkin.not_open_text", day=on, time=clock(local, time_zone))
    weekday = say(f"checkin.weekday.{local.weekday()}")
    return card("clock", say("checkin.not_open", day=weekday), text, foot="")


def closed() -> str:
    return card("archive", say("checkin.closed"), say("checkin.closed_text"), foot="")


def off_venue(ssid: str | None, retry: str) -> str:
    join = say("checkin.join", ssid=ssid) if ssid else say("checkin.join_venue")
    text = say("checkin.off_venue_text", join=join)
    return card("pin", say("checkin.off_venue"), text, _again(retry))


def expired(rotation_seconds: int) -> str:
    """ "Scan again" opens the camera where the browser can read a QR code (check-in.js); the
    info desk is the way on when that fails."""
    scan = (
        f'<button type="button" class="{BUTTON}" data-lanstage-scan>'
        f"{ui.esc(say('checkin.scan'))}</button>"
        '<p class="lanstage-small lanstage-muted" data-lanstage-scan-hint hidden>'
        f"{ui.esc(say('checkin.scan_hint'))}</p>"
        f"<template data-lanstage-close>{ui.esc(say('checkin.close'))}</template>"
    )
    text = say("checkin.expired_text", n=rotation_seconds)
    foot = f'<p class="lanstage-small lanstage-muted">{ui.esc(say("checkin.desk"))}</p>'
    return card("clock", say("checkin.expired"), text, scan, foot) + SCRIPT


def done(
    title: str, text: str, wifi: list[dict[str, Any]], now: dict[str, Any] | None, zone: str
) -> str:
    """The confirmation, then what is useful right now: the Wi-Fi and what is on."""
    rows = []
    for network in wifi[:2]:
        password = network.get("password")
        reveal = (
            '<details class="lanstage-checkin__reveal">'
            f"<summary>{ui.esc(say('now.wifi_show'))}</summary>"
            f"<code>{ui.esc(password)}</code></details>"
            if password
            else ""
        )
        rows.append(
            f'<div class="lanstage-checkin__row">{ui.icon("info")}<div>'
            f"<b>{ui.esc(say('checkin.wifi', ssid=network.get('ssid')))}</b>{reveal}</div></div>"
        )
    current = (now or {}).get("current") or []
    if current:
        item = current[0]
        late = item.get("delay_minutes") or 0
        badge = (
            f' <span class="lanstage-badge lanstage-badge--late">+{late} min</span>'
            if late > 0
            else ""
        )
        where = [str(item["location"])] if item.get("location") else []
        ends = parse_time(item.get("ends_at"))
        if ends is not None:
            where.append(say("now.until", time=clock(ends, zone)))
        rows.append(
            f'<div class="lanstage-checkin__row">{ui.icon("calendar")}<div>'
            f"<b>{ui.esc(say('checkin.now', title=item.get('title')))}</b>{badge}"
            f'<p class="lanstage-muted">{ui.esc(" · ".join(where))}</p></div></div>'
        )
    extra = f'<div class="lanstage-checkin__rows">{"".join(rows)}</div>' if rows else ""
    return card("check-circle", title, text, extra, foot="")
