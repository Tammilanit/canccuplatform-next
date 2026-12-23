"""The Modules card's confirm (#745; the admin control room brief, sheet 04 C): switching a part off
asks first and says what happens while it is off, then names its live work, read from the part's
own status (the same read as its control center tile). Nothing is refused for live work: it waits,
hidden, until the part is on again. Keeping it on is the primary way; switching off is the quiet
danger one, so the eye lands on the safe choice."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from typing import Any

from lanstage_kit.ui import esc, notice

from .module_parts import PARTS, count, number
from .tiles import Reads


def they(n: int, one: str, many: str) -> str:
    """The words after a count: about one thing, or about several."""
    return one if n == 1 else many


# The live work each part may have (E1 A): what stays as it is, hidden, while the part is off.
LIVE: dict[str, Callable[[Mapping[str, Any]], str | None]] = {
    "pizza": lambda s: (
        f"{count(n, 'order is', 'orders are')} open. "
        f"{they(n, 'It stays as it is', 'They stay as they are')}, hidden."
        if (n := number(s, "open_orders"))
        else None
    ),
    "tournament": lambda s: (
        f"{count(n, 'session is', 'sessions are')} running. "
        f"{they(n, 'It stays as it is', 'They stay as they are')}, hidden."
        if (n := number(s, "sessions_running"))
        else None
    ),
    "moments": lambda s: (
        f"{count(n, 'moment is', 'moments are')} on the screens. "
        f"{they(n, 'It waits', 'They wait')}, off the screens."
        if (n := number(s, "on_air"))
        else None
    ),
    "screen": lambda s: (
        f"{count(n, 'screen is', 'screens are')} online. {they(n, 'It stays', 'They stay')} paired."
        if (n := number(s, "online"))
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
    names = " and ".join(PARTS[m].name for m in off)
    back = action.removesuffix("/modules")
    blocks = []
    for module in off:
        part = PARTS[module]
        lines = "".join(f"<li>{esc(line)}</li>" for line in part.off)
        live = live_words(module, reads)
        blocks.append(
            f"<p>While {esc(part.name)} is off:</p>"
            f'<ul class="lanstage-checks">{lines}</ul>' + (notice("warn", live) if live else "")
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
        '<button class="lanstage-button lanstage-button--danger-ghost" type="submit">'
        f"Switch {esc(names)} off</button>"
        f'<a class="lanstage-button lanstage-button--primary" href="{esc(back)}#modules">'
        "Keep it on</a></form></section>"
    )
