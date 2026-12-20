""" "What the hall sees" in the Settings page's right column (#1184, #1240, frame r5-08a): a mini
screen for each screen a group's timings lead to, so the organiser sees what a value changes.
Drawn by the page itself in the event's colours and faces (the admin tokens the page already
links), never a live screen, a screenshot or a frame in the form: the full-screen poster, the
Dashboard with the food box after it, and the last call's final stretch (packages/ui's
`lanstage-mini`). Their words are the demo event's, as the frame shows them."""

from __future__ import annotations

from lanstage_kit.ui import esc

# Screen studio's zones: a zone's editor holds "Preview on a screen…" (contracts/screen.md).
PREVIEW_HREF = "/admin/screen/zones"


def _el(cls: str, text: str = "", tag: str = "span") -> str:
    return f'<{tag} class="lanstage-mini__{cls}">{text}</{tag}>'


_TICKER = _el("ticker", _el("chip", "Info") + "Quiet hours in the hall · Water at the info desk")
_QR = _el("qr")

_FACTS = _el("line", "14 pizzas for 11 people") + _el("place", "Collect at the info desk")
_BOXES = "".join(
    _el("box", _el("label", label))
    for label in ("Run of show", "Online", "Rooms", "Top games", "Right now")
)
_FOOD_BOX = _el(
    "box lanstage-mini__box--warm", _el("label", "Food") + _el("line", "Pizza is here") + _QR
)
_NAMES = "".join(
    _el("name", n) for n in ("Nova", "Pike", "Vega", "Juno", "Lynx", "Orion", "Talos", "Wren")
)

# Each look as the frame's thumbnail draws it (r5-01, r5-02, r5-09c), at the screen's 16:9.
_LOOKS: dict[str, str] = {
    "poster": (
        _el("top", _el("chip", "Food") + "Order 2 · Demo Pizzeria")
        + _el("clock", "23:31")
        + _el("title", "Pizza is here!", "strong")
        + _el("pizza")
        + _el("facts", _FACTS)
        + _QR
        + _TICKER
    ),
    "dashboard": (
        _el("head", "Demo Event") + _el("head", "23:36") + _el("grid", _BOXES + _FOOD_BOX) + _TICKER
    ),
    "final": (
        _el("top", _el("chip", "Last chance") + "Sign-up closes 22:58")
        + _el("clock", "22:53")
        + _el("count", "04:49", "strong")
        + _el("bar")
        + _el("names", _NAMES)
        + _QR
    ),
}


def _mini(look: str, caption: str) -> str:
    # One picture to a screen reader: the caption names it, its words are the frame's dummy text.
    return (
        f'<div class="lanstage-mini lanstage-mini--{look}" role="img" aria-label="{esc(caption)}">'
        f'<div class="lanstage-mini__screen" aria-hidden="true">{_LOOKS[look]}</div></div>'
    )


def previews_html(previews: tuple[tuple[str, str], ...]) -> str:
    """The card of mini screens with their captions above them, or nothing without previews."""
    if not previews:
        return ""
    figures = "".join(
        f'<figure class="lanstage-previews__item"><figcaption>{esc(caption)}</figcaption>'
        f"{_mini(look, caption)}</figure>"
        for caption, look in previews
    )
    return (
        '<aside class="lanstage-card lanstage-previews">'
        f'<h2 class="lanstage-card__title">What the hall sees</h2>{figures}{preview_button()}'
        "</aside>"
    )


def preview_button() -> str:
    """ "Preview on a screen…" under the mini screens: shown with or without edits (the save bar
    hides while nothing changed), and in a new tab, so leaving for Screen studio never drops the
    form's edits (#1258)."""
    return (
        f'<a class="lanstage-button lanstage-button--ghost" href="{PREVIEW_HREF}" target="_blank"'
        ' rel="noopener" data-lanstage-preview>Preview on a screen…</a>'
    )
