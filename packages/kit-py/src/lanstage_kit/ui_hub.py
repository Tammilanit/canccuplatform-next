"""The hub's one menu on every attendee page (#1555): the twin of packages/ui's src/hub-bar.ts, in
the same markup (tests/test_ui_hub.py holds both to packages/ui's test/hub-bar-cases.json).

Both draw from packages/ui's src/hub-bar.json, the one file of the menu's entries, their order
and icons, and take its words from src/i18n/<language>.json beside it (#1601): kit-py keeps no
copy. A module that draws hub pages finds the files as it finds ui.css (its image copies them and
names hub-bar.json, its source sits beside them in the repo) and hands the path to `hub_spec` and
`hub_texts`; read on first use only, so a module that draws no hub page needs none."""

from __future__ import annotations

import json
from collections.abc import Mapping
from functools import cache
from pathlib import Path
from typing import Any

from . import i18n
from .access import modules_off
from .ui_base import LOGO_URL, Viewer, esc, icon, menu_for

SHEET = "lanstage-hubmore"


def repo_file(here: Path) -> Path:
    """packages/ui's file as seen from an editable kit's `here`: the nearest packages/ui above it.
    Not a fixed depth: mutmut tests a copy one level deeper, in packages/kit-py/mutants/."""
    for parent in here.parents:
        if (parent / "ui/src/hub-bar.json").is_file():
            return parent / "ui/src/hub-bar.json"
    return here.parents[3] / "ui/src/hub-bar.json"


# Where an editable kit sits in the repo: its own tests and a dev server read the file here.
REPO_FILE = repo_file(Path(__file__).resolve())


@cache
def hub_spec(path: Path = REPO_FILE) -> dict[str, Any]:
    """The menu's entries as packages/ui's src/hub-bar.json at `path` holds them."""
    spec: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    return spec


@cache
def hub_texts(path: Path = REPO_FILE) -> i18n.Catalog:
    """packages/ui's texts (`hub.<entry id>` and the bar's own), from src/i18n beside `path`."""
    return i18n.Catalog.load(path.parent / "i18n")


def hub_bar(
    *,
    event_name: str | None,
    current: str | None,
    flags: Mapping[str, Any],
    viewer: Viewer | None,
    sign_in: str,
    unread: int | None = None,
    lang: str = "en",
    spec: Mapping[str, Any] | None = None,
    texts: i18n.Catalog | None = None,
    states: Mapping[str, str] | None = None,
    bell_count: bool = True,
) -> str:
    """The hub's header, bell and bar (HTML): `current` is the page's entry id, `viewer` None for
    a guest, `sign_in` where Sign in leads with the way back, `unread` the bell's count, and
    `bell_count` False leaves out the bell's script, which reads the count live in the browser.

    `states`: a few words beside an entry of More's sheet, by entry id (Now's, #1557: "Order
    open"); an entry without one says nothing. Only Now draws them, from the reads it makes for
    its boxes, so hub-bar.ts has no twin of it and no other page waits for them."""
    bar = spec or hub_spec()
    said = (texts or hub_texts()).words(lang)
    off = modules_off(flags)

    def word(key: str) -> str:
        return said(f"hub.{key}")

    def say(e: Mapping[str, Any]) -> str:
        return word(e["id"])

    def shown(e: Mapping[str, Any]) -> bool:
        return e.get("served") is not False and e.get("module") not in off

    def here(entry_id: str) -> str:
        return ' aria-current="page"' if current == entry_id else ""

    tabs = [t for t in bar["tabs"] if shown(t)]
    narrow = [t for t in tabs if t.get("phone") == "more"]
    menu = menu_for(viewer, off) if viewer is not None else []
    organiser = menu[0]["items"][0]["href"] if menu else None
    more = [e for e in bar["more"] if shown(e) and (not e.get("crew") or organiser is not None)]
    in_more = any(e["id"] == current for e in more)
    in_narrow = any(e["id"] == current for e in narrow)
    more_cls = (
        " lanstage-hubbar__item--in"
        if in_more
        else " lanstage-hubbar__item--here"
        if in_narrow
        else ""
    )

    def tab(t: Mapping[str, Any]) -> str:
        wide = " lanstage-hubbar__item--wide" if t.get("phone") == "more" else ""
        return (
            f'<a class="lanstage-hubbar__item{wide}" href="{esc(t.get("href", "/"))}"'
            f'{here(t["id"])} data-hub="{esc(t["id"])}">{icon(t["icon"])}'
            f"<span>{esc(say(t))}</span></a>"
        )

    def item(e: Mapping[str, Any], cls: str = "") -> str:
        href = (organiser or "/admin/") if e.get("crew") else e.get("href", "/")
        said = (states or {}).get(e["id"])
        state = f'<small class="lanstage-hubmore__state">{esc(said)}</small>' if said else ""
        return (
            f'<a class="lanstage-hubmore__item{cls}" href="{esc(href)}"{here(e["id"])}'
            f' data-hub="{esc(e["id"])}">{icon(e["icon"])}<span>{esc(say(e))}</span>{state}</a>'
        )

    if viewer is None:
        way = (
            f'<a class="lanstage-hubmore__item" href="{esc(sign_in)}" data-hub="sign_in">'
            f"{icon('users')}<span>{esc(word('sign_in'))}</span></a>"
        )
    else:
        way = (
            '<form method="post" action="/admin/sign-out"><button class="lanstage-hubmore__item"'
            f' type="submit" data-hub="sign_out">{icon("out")}<span>{esc(word("sign_out"))}'
            "</span></button></form>"
        )

    count = unread if viewer is not None and unread is not None and unread > 0 else 0
    bell = ""
    b = bar["bell"]
    if shown(b):
        label = say(b)
        if count:
            label = f"{label}, {word('unread').replace('{n}', str(count))}"
        badge = (
            f'<span class="lanstage-hubbell__count" aria-hidden="true">{count}</span>'
            if count
            else ""
        )
        bell = (
            f'<a class="lanstage-hubbell" href="{esc(b.get("href", "/"))}"'
            f' aria-label="{esc(label)}"'
            f'{here(b["id"])} data-hub="{esc(b["id"])}">{icon(b["icon"])}{badge}</a>'
        )
        if b.get("script") and bell_count:
            # The count is per browser (what the bell page last showed it): only a script can.
            bell += f'<script src="{esc(b["script"])}" defer></script>'

    name = event_name if event_name is not None else word("event")
    return (
        '<header class="lanstage-hubhead"><a class="lanstage-hubhead__event" href="/">'
        f'<img class="lanstage-hubhead__logo" src="{LOGO_URL}" alt="">'
        f'<span class="lanstage-hubhead__name">{esc(name)}</span></a>'
        f'<nav class="lanstage-hubbar" aria-label="{esc(word("hub"))}">'
        + "".join(tab(t) for t in tabs)
        + f'<button class="lanstage-hubbar__item{more_cls}" type="button" popovertarget="{SHEET}"'
        f' data-hub="more">{icon("more")}<span>{esc(word("more"))}</span></button></nav>{bell}'
        f'<div class="{SHEET}" id="{SHEET}" popover>'
        + "".join(item(t, " lanstage-hubmore__item--phone") for t in narrow)
        + "".join(item(e) for e in more)
        + f"{way}</div></header>"
    )
