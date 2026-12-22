"""The Modules card on the Event page (#745; the admin control room brief, sheet 04, U4 A, D2 A,
E1 A): every part with what it is, how it is doing now behind its dot (the tone of its control
center tile, from the same read), its switch or "Always on", and its settings. An off part's row
stays, dimmed. Switching a part off asks first (module_confirm.py). The switch is the part's
`<module>.enabled` flag (contracts/flags.yaml)."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from typing import Any

from lanstage_kit.rights import Session
from lanstage_kit.ui import esc, notice

from .event_widgets import EventData, Retry, card
from .event_widgets import status as _status
from .event_widgets import typed as _typed
from .module_confirm import confirm_card
from .module_parts import ALWAYS_ON, PARTS, SWITCHED, Part, count, flag_of, is_on, number
from .tiles import Reads, left_today, now_and_next, tone_of, when

OFF_WORDS = "Off · not used at this event"
NO_ANSWER = "No answer"


# How each part with a status read is doing (sheet 04's Now column), from the same read as its
# control center tile (parts_api, the part's contract). `now` and `zone` give times in words.
Said = Callable[[Mapping[str, Any], datetime, str], str]


def _screen(s: Mapping[str, Any], now: datetime, zone: str) -> str:
    devices = number(s, "devices")
    return (
        f"{number(s, 'online')} of {devices} screens online" if devices else "No screen paired yet"
    )


def _food(s: Mapping[str, Any], now: datetime, zone: str) -> str:
    n, closes = number(s, "open_orders"), s.get("next_close_at")
    if not n:
        return "No order open"
    return count(n, "order open", "orders open") + (
        f" · closes {when(str(closes), now, zone)}" if closes else ""
    )


def _tournament(s: Mapping[str, Any], now: datetime, zone: str) -> str:
    n, after = number(s, "sessions_running"), s.get("next_session_at")
    if n:
        return count(n, "session running", "sessions running")
    return f"Next session {when(str(after), now, zone)}" if after else "No session planned"


def _moments(s: Mapping[str, Any], now: datetime, zone: str) -> str:
    n, after = number(s, "on_air"), s.get("next_announcement_at")
    head = f"{n} on the screens" if n else "Nothing on the screens"
    return head + (f" · announcement {when(str(after), now, zone)}" if after else "")


def _notify(s: Mapping[str, Any], now: datetime, zone: str) -> str:
    return count(number(s, "push_subscriptions"), "person subscribed", "people subscribed")


def _games(s: Mapping[str, Any], now: datetime, zone: str) -> str:
    n = number(s, "playing")
    return count(n, "game being played", "games being played") if n else "No game being played"


# The client's status as `GET /api/bot/connection` names it (contracts/bot.md), with its dot.
BOT_CLIENT = {
    "ready": ("Connected to the event's server", "ok"),
    "rate_limited": ("Connected to the event's server · slowed by Discord", "late"),
    "connecting": ("Connecting to Discord", "late"),
    "paused": ("Not connected · paused", "down"),
    "failed": ("Not connected · check its connection", "down"),
}


def _bot(s: Mapping[str, Any]) -> tuple[str, str]:
    if s.get("client") is None:
        return "No Discord bot on this platform", ""
    if not s.get("guild_bound"):
        return "Not on a server yet", ""
    return BOT_CLIENT.get(str(s["client"]), (NO_ANSWER, "down"))


NOW_WORDS: dict[str, Said] = {
    "screen": _screen,
    "pizza": _food,
    "tournament": _tournament,
    "moments": _moments,
    "notify": _notify,
    "games": _games,
    "bot": lambda s, now, zone: _bot(s)[0],
}
# The dot of a part with no control center tile; the others take their tile's (tiles.tone_of).
OWN_TONES: dict[str, Callable[[Mapping[str, Any]], str]] = {
    "games": lambda s: "ok" if number(s, "playing") else "",
    "bot": lambda s: _bot(s)[1],
}


def _run_of_show(items: list[dict[str, Any]], now: datetime, zone: str) -> str:
    current, _ = now_and_next(items, now)
    left = left_today(items, now, zone)
    late = max((int(i.get("delay_minutes") or 0) for i in [*current, *left]), default=0)
    head = count(len(left), "item left today", "items left today") if left else "Nothing more today"
    return f"{head} · {f'{late} min late' if late else 'on time'}"


def now_words(module: str, reads: Reads | None, now: datetime, zone: str) -> str:
    """One line on how the part is doing; "On" for a part with no status read."""
    try:
        if module == "agenda":
            items = reads.items if reads is not None else None
            return NO_ANSWER if items is None else _run_of_show(items, now, zone)
        said = NOW_WORDS.get(module)
        if said is None:
            return "On"
        found = reads.status.get(module) if reads is not None else None
        return NO_ANSWER if found is None else said(found, now, zone)
    except (ValueError, TypeError, AttributeError):  # a part that broke its own contract
        return NO_ANSWER


def now_line(module: str, reads: Reads | None, now: datetime, zone: str) -> tuple[str, str]:
    """The Now column: the words and the tone of the dot before them; a part that did not answer
    is "down", as its tile; one with no read and no tile is plain."""
    said = now_words(module, reads, now, zone)
    if said == NO_ANSWER:
        return said, "down"
    if reads is None:
        return said, ""
    own, found = OWN_TONES.get(module), reads.status.get(module)
    if own is not None and found is not None:
        return said, own(found)
    return said, tone_of(module, reads, now, zone) or ""


def _row(part: Part, line: tuple[str, str], control: str, settings: str, off: bool = False) -> str:
    said, tone = line
    # The words carry the meaning; the dot is for the eye alone.
    now = (
        f'<span class="lanstage-dot lanstage-dot--{tone or "plain"}" aria-hidden="true"></span>'
        + esc(said)
    )
    dimmed = ' class="lanstage-modules__off"' if off else ""
    return (
        f"<tr{dimmed}><td><strong>{esc(part.name)}</strong>"
        f'<span class="lanstage-table__sub lanstage-hide-phone">{esc(part.about)}</span>'
        f'<span class="lanstage-table__sub lanstage-only-phone">{now}</span></td>'
        f'<td class="lanstage-hide-phone">{now}</td><td>{control}</td>'
        f'<td class="lanstage-hide-phone">{settings}</td></tr>'
    )


def modules_section(session: Session, data: EventData, retry: Retry | None, action: str) -> str:
    if data.confirm is not None:
        going, typed = data.confirm
        return confirm_card(going, typed, data.parts, action)
    flags = data.flags
    can = session.has("tenants.flags.write") and flags is not None
    entered = _typed("modules", retry)
    zone = str(data.ctx.get("time_zone") or "UTC") if data.ctx else "UTC"
    clock = data.now or datetime.now(UTC)

    def settings(module: str) -> str:
        href = data.settings_links.get(module)
        return f'<a href="{esc(href)}">Settings →</a>' if href else ""

    always = '<span class="lanstage-modules__always">Always on</span>'
    rows = [
        _row(p, now_line(p.module, data.parts, clock, zone), always, settings(p.module))
        for p in ALWAYS_ON
    ]
    for part in SWITCHED:
        on = is_on(flags, part.module)
        line = now_line(part.module, data.parts, clock, zone) if on else (OFF_WORDS, "")
        if can:
            # After a refusal the switches stay as the person left them (an unticked box is absent).
            ticked = flag_of(part.module) in entered if entered else on
            control = (
                f'<input class="lanstage-switch" type=checkbox role=switch id="mod-{part.module}" '
                f'name="{esc(flag_of(part.module))}" value="1"{" checked" if ticked else ""}>'
                f'<label class="lanstage-sr-only" for="mod-{part.module}">'
                f"{esc(part.name)}</label>"
            )
        else:
            control = "On" if on else "Off"
        rows.append(_row(part, line, control, settings(part.module), off=not on))
    off = sum(not is_on(flags, p.module) for p in SWITCHED)
    head = _status(data, "modules", retry) + (
        '<p class="lanstage-card__desc">Switch on the parts this event uses. Off hides a part and '
        "stops what it would do; its data stays. "
        f"{len(PARTS) - off} on · {off} off</p>"
    )
    if flags is None:
        head += notice("warn", "The module switches didn't answer.")
    table = (
        '<table class="lanstage-table lanstage-modules"><thead class="lanstage-hide-phone"><tr>'
        "<th>Part</th><th>Now</th><th>On</th><th>Settings</th></tr></thead>"
        f"<tbody>{''.join(rows)}</tbody></table>"
    )
    if not can:
        return card("modules", "Modules", head + table)
    version = flags["flags_version"] if flags else 0
    return card("modules", "Modules", head, form=(action, version, table), version="flags_version")
