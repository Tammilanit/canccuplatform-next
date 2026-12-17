""" "What the hall sees" beside a settings card (#1184, frame r5-08a): a small sketch of each screen
a group's timings lead to, so the organiser sees what a value changes. Drawn here as SVG in the
form's own colours (no screenshots to keep in step with the screens): the full-screen poster,
the Dashboard with the warm box after it, and the takeover's final stretch."""

from __future__ import annotations

from canccu_kit.ui import esc

# Each look in a 160 by 90 frame: rectangles as (x, y, w, h, class).
_LOOKS: dict[str, tuple[tuple[int, int, int, int, str], ...]] = {
    # "Pizza is here", first minute: the title, the art, the names, the QR, the ticker.
    "poster": (
        (8, 10, 92, 14, "lit"),
        (8, 30, 34, 34, "warm"),
        (48, 32, 56, 6, "line"),
        (48, 44, 70, 6, "line"),
        (48, 56, 50, 6, "line"),
        (126, 30, 26, 26, "qr"),
        (4, 78, 152, 8, "line"),
    ),
    # After it: the Dashboard's boxes, the food box warm in its corner.
    "dashboard": (
        (4, 4, 74, 8, "line"),
        (82, 4, 74, 8, "line"),
        (4, 16, 48, 28, "box"),
        (56, 16, 48, 28, "box"),
        (108, 16, 48, 28, "box"),
        (4, 48, 48, 26, "box"),
        (56, 48, 48, 26, "box"),
        (108, 48, 48, 26, "warm"),
        (4, 78, 152, 8, "line"),
    ),
    # The last call's final stretch: the big countdown, its bar, the names, the QR.
    "final": (
        (8, 8, 40, 6, "lit"),
        (8, 18, 96, 26, "warm"),
        (8, 48, 96, 3, "lit"),
        (8, 56, 28, 5, "line"),
        (42, 56, 28, 5, "line"),
        (76, 56, 28, 5, "line"),
        (8, 66, 28, 5, "line"),
        (42, 66, 28, 5, "line"),
        (116, 18, 36, 36, "qr"),
    ),
}


def _sketch(look: str, caption: str) -> str:
    rects = "".join(
        f'<rect class="canccu-previews__{kind}" x="{x}" y="{y}" width="{w}" height="{h}" rx="2"/>'
        for x, y, w, h, kind in _LOOKS[look]
    )
    return (
        f'<svg class="canccu-previews__sketch" viewBox="0 0 160 90" role="img" '
        f'aria-label="{esc(caption)}">{rects}</svg>'
    )


def previews_html(previews: tuple[tuple[str, str], ...]) -> str:
    """The column of sketches with their captions, or nothing for a group without previews."""
    if not previews:
        return ""
    figures = "".join(
        f'<figure class="canccu-previews__item">{_sketch(look, caption)}'
        f"<figcaption>{esc(caption)}</figcaption></figure>"
        for caption, look in previews
    )
    return (
        '<aside class="canccu-previews">'
        f'<h3 class="canccu-previews__title">What the hall sees</h3>{figures}</aside>'
    )
