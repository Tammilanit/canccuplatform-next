"""The Modules card on the Event page (#745; the admin control room brief, sheet 04, U4 A, D2 A,
E1 A): every part with what it is, how it is doing now, its switch or "Always on", and its
settings. Switching a part off asks first: the card turns into the confirm, which says what
happens while the part is off and names its live work, read from the part's own status (the same
read as its control center tile). Nothing is refused for live work: it waits, hidden, until the
part is on again. The switch is the part's `<module>.enabled` flag (contracts/flags.yaml)."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from lanstage_kit.rights import Session
from lanstage_kit.ui import esc, notice

from .event_widgets import EventData, Retry, card
from .event_widgets import status as _status
from .event_widgets import typed as _typed
from .tiles import Reads, left_today, now_and_next, when

OFF_WORDS = "Off · not used at this event"
NO_ANSWER = "No answer"


@dataclass(frozen=True)
class Part:
    module: str
    name: str
    about: str
    # What happens while it is off (sheet 04 C), after "While <name> is off:".
    off: tuple[str, ...] = ()


# Always on (U4 A): the event cannot run without them, so they have no switch.
ALWAYS_ON = (
    Part("agenda", "Run of show", "The event's one schedule"),
    Part("admin", "Admin", "Settings, people and health"),
    Part("tenants", "Sign-in", "Who gets in, and their roles"),
    Part("theming", "Look", "The event's look on every page"),
)
_PAGES = "its pages say it is not at this event"
# The rest in sheet 04's order. Each line is what that part does while off (#745, contracts).
SWITCHED = (
    Part(
        "screen",
        "Screens",
        "Hall screens and their content",
        (
            f"Screens leaves the menu; {_PAGES}.",
            "The hall screens stay paired but show nothing but an emergency until Screens is on "
            "again.",
            "Schedules, content and pairings stay as they are.",
        ),
    ),
    Part(
        "pizza",
        "Food",
        "Group pizza orders and pickup",
        (
            f"Food leaves the menu and the hub; {_PAGES}.",
            "Pizza orders stay in the run of show, but nothing opens, closes or reminds.",
            "The food box leaves the screens and Food's Discord commands go away.",
        ),
    ),
    Part(
        "tournament",
        "Tournament",
        "Sessions, matches and standings",
        (
            f"Tournament leaves the menu and the hub; {_PAGES}.",
            "Its boxes leave the screens and its Discord commands go away.",
        ),
    ),
    Part(
        "moments",
        "Moments",
        "Announcements, spotlights and stories",
        (
            f"Moments leaves the menu; {_PAGES}.",
            "Its rules, scheduled announcements and stories stop, and its moments leave the "
            "screens until it is on again.",
            "An emergency still reaches the screens: the emergency page stays open.",
        ),
    ),
    Part(
        "notify",
        "Notifications",
        "Push to phones and browsers",
        (
            f"Notifications leaves the menu and the hub; {_PAGES}.",
            "No push goes out, neither scheduled nor sent by hand. Subscriptions stay.",
        ),
    ),
    Part(
        "games",
        "Games",
        "What people play right now",
        (
            f"Games leaves the menu and the hub; {_PAGES}.",
            "Its boxes leave the screens and its Discord commands go away.",
        ),
    ),
    Part(
        "bot",
        "Discord bot",
        "Commands and posts in Discord",
        (
            "The bot's commands go from the event's server and it posts nothing there.",
            "Its channels and settings stay.",
        ),
    ),
)
PARTS = {p.module: p for p in (*ALWAYS_ON, *SWITCHED)}


def flag_of(module: str) -> str:
    return f"{module}.enabled"


def is_on(flags: Mapping[str, Any] | None, module: str) -> bool:
    """On unless its flag says false: a flag never saved is on (contracts/flags.yaml)."""
    return flags is None or dict(flags.get("flags", {})).get(flag_of(module)) is not False


def _n(count: int, one: str, many: str) -> str:
    return f"{count} {one if count == 1 else many}"


def _int(found: Mapping[str, Any], field: str) -> int:
    return int(found.get(field) or 0)


# How each part with a status read is doing (sheet 04's Now column), from the same read as its
# control center tile (parts_api, the part's contract). `now` and `zone` give times in words.
Said = Callable[[Mapping[str, Any], datetime, str], str]


def _screen(s: Mapping[str, Any], now: datetime, zone: str) -> str:
    devices = _int(s, "devices")
    return f"{_int(s, 'online')} of {devices} screens online" if devices else "No screen paired yet"


def _food(s: Mapping[str, Any], now: datetime, zone: str) -> str:
    count, closes = _int(s, "open_orders"), s.get("next_close_at")
    if not count:
        return "No order open"
    return _n(count, "order open", "orders open") + (
        f" · closes {when(str(closes), now, zone)}" if closes else ""
    )


def _tournament(s: Mapping[str, Any], now: datetime, zone: str) -> str:
    count, after = _int(s, "sessions_running"), s.get("next_session_at")
    if count:
        return _n(count, "session running", "sessions running")
    return f"Next session {when(str(after), now, zone)}" if after else "No session planned"


def _moments(s: Mapping[str, Any], now: datetime, zone: str) -> str:
    count, after = _int(s, "on_air"), s.get("next_announcement_at")
    head = f"{count} on the screens" if count else "Nothing on the screens"
    return head + (f" · announcement {when(str(after), now, zone)}" if after else "")


def _notify(s: Mapping[str, Any], now: datetime, zone: str) -> str:
    return _n(_int(s, "push_subscriptions"), "person subscribed", "people subscribed")


NOW_WORDS: dict[str, Said] = {
    "screen": _screen,
    "pizza": _food,
    "tournament": _tournament,
    "moments": _moments,
    "notify": _notify,
}


def _run_of_show(items: list[dict[str, Any]], now: datetime, zone: str) -> str:
    current, _ = now_and_next(items, now)
    left = left_today(items, now, zone)
    late = max((int(i.get("delay_minutes") or 0) for i in [*current, *left]), default=0)
    head = _n(len(left), "item left today", "items left today") if left else "Nothing more today"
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


# The live work each part may have (E1 A): what stays as it is, hidden, while the part is off.
LIVE: dict[str, Callable[[Mapping[str, Any]], str | None]] = {
    "pizza": lambda s: (
        f"{_n(n, 'order is', 'orders are')} open. They stay as they are, hidden."
        if (n := _int(s, "open_orders"))
        else None
    ),
    "tournament": lambda s: (
        f"{_n(n, 'session is', 'sessions are')} running. They stay as they are, hidden."
        if (n := _int(s, "sessions_running"))
        else None
    ),
    "moments": lambda s: (
        f"{_n(n, 'moment is', 'moments are')} on the screens. They wait, off the screens."
        if (n := _int(s, "on_air"))
        else None
    ),
    "screen": lambda s: (
        f"{_n(n, 'screen is', 'screens are')} online. They stay paired."
        if (n := _int(s, "online"))
        else None
    ),
}


def live_words(module: str, reads: Reads | None) -> str | None:
    """What runs in the part now, in words; None when nothing does or the part has none."""
    said = LIVE.get(module)
    if said is None:
        return None
    found = reads.status.get(module) if reads is not None else None
    name = PARTS[module].name
    if found is None:
        return f"What runs in {name} could not be read."
    try:
        return said(found)
    except (ValueError, TypeError):
        return f"What runs in {name} could not be read."


def confirm_card(off: list[str], typed: Mapping[str, str], reads: Reads | None, action: str) -> str:
    """Sheet 04 C: what happens while the parts are off, their live work, and the two ways on."""
    names = " and ".join(PARTS[m].name for m in off)
    back = action.removesuffix("/modules")
    blocks = []
    for module in off:
        part = PARTS[module]
        lines = "".join(f"<li>{esc(line)}</li>" for line in part.off)
        live = live_words(module, reads)
        blocks.append(
            f"<p><strong>While {esc(part.name)} is off:</strong></p>"
            f'<ul class="lanstage-plain-list">{lines}</ul>'
            + (f"<p><strong>{esc(live)}</strong></p>" if live else "")
        )
    hidden = "".join(
        f'<input type=hidden name="{esc(k)}" value="{esc(v)}">'
        for k, v in typed.items()
        if k != "confirm"
    )
    return (
        '<section class="lanstage-card lanstage-confirm" id="modules" aria-labelledby='
        f'"modules-title"><h2 class="lanstage-card__title" id="modules-title">Switch {esc(names)}'
        f" off?</h2>{''.join(blocks)}<p>Nothing is deleted. Switch {esc(names)} on again and "
        "everything is where you left it.</p>"
        f'<form method=post action="{esc(action)}" class="lanstage-cluster">{hidden}'
        '<input type=hidden name="confirm" value="1">'
        '<button class="lanstage-button lanstage-button--danger" type="submit">'
        f"Switch {esc(names)} off</button>"
        f'<a class="lanstage-button lanstage-button--secondary" href="{esc(back)}#modules">'
        "Keep it on</a></form></section>"
    )


def _row(part: Part, now: str, control: str, settings: str) -> str:
    return (
        f"<tr><td><strong>{esc(part.name)}</strong>"
        f'<span class="lanstage-table__sub lanstage-hide-phone">{esc(part.about)}</span>'
        f'<span class="lanstage-table__sub lanstage-only-phone">{esc(now)}</span></td>'
        f'<td class="lanstage-hide-phone">{esc(now)}</td><td>{control}</td>'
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

    rows = [
        _row(p, now_words(p.module, data.parts, clock, zone), "Always on", settings(p.module))
        for p in ALWAYS_ON
    ]
    for part in SWITCHED:
        on = is_on(flags, part.module)
        said = now_words(part.module, data.parts, clock, zone) if on else OFF_WORDS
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
        rows.append(_row(part, said, control, settings(part.module)))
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
