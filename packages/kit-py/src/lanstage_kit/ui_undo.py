"""The markup that the organiser pages' undo bar and in-page question read (#1603, packages/ui's
undo.js, which every organiser shell loads), the twin of packages/ui's undo.ts: both are held to
packages/ui/test/undo-cases.json."""

from __future__ import annotations

from .ui_base import esc


def _attrs(values: dict[str, str | bool | None]) -> str:
    out = ""
    for name, value in values.items():
        if value is None or value is False:
            continue
        out += f" {name}" if value is True else f' {name}="{esc(value)}"'
    return out


def ask_attrs(title: str, follows: str, loss: str, act: str, keep: str = "Keep it") -> str:
    """A form or a submit button that asks on the page first: the title, what follows, the loss
    (ending "This can't be undone."), the button that does it, the one that keeps."""
    return _attrs(
        {
            "data-lanstage-ask": True,
            "data-ask-title": title,
            "data-ask-follows": follows,
            "data-ask-loss": loss,
            "data-ask-act": act,
            "data-ask-keep": keep,
        }
    )


def undo_attrs(text: str, hide: str | None = None, next: str | None = None) -> str:
    """A form or a submit button whose request waits 10 s with Undo; `hide` selects what the page
    hides meanwhile (the item's row, its sheet); `next`: the page to go to once the request went
    out (the gone thing's own page)."""
    values: dict[str, str | bool | None] = {
        "data-lanstage-undo": True,
        "data-undo-text": text,
        "data-undo-hide": hide,
        "data-undo-next": next,
    }
    return _attrs(values)


def undo_bar(
    text: str, url: str, *, method: str = "POST", strip: str | None = None, reload: bool = False
) -> str:
    """A way back after a change made at once, drawn by the page the change redirected to: Undo
    sends `method` to `url`. `strip`: the address parameter that drew it, dropped so a reload
    draws no bar; `reload`: the page is drawn again after the undo."""
    values: dict[str, str | bool | None] = {
        "hidden": True,
        "data-lanstage-undo-bar": True,
        "data-undo-back": url,
        "data-undo-method": method,
        "data-undo-strip": strip,
        "data-undo-reload": reload,
    }
    return f"<div{_attrs(values)}>{esc(text)}</div>"
