"""The Settings form of one part (docs/design/mockups.html, sheet 4): its declared settings in
their groups, a card each, and the save bar. settings.js keeps the bar's count and each "Was 45."
in step with the form and saves without leaving the page, so a save that fails keeps the change;
without the script the form posts as usual and the server answers the same states."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from lanstage_kit import KitError, VersionConflict
from lanstage_kit.ui import esc, notice

from .declarations import Group, Setting
from .forms import control_value, field_html, label_parts
from .pages import BASE
from .picture_field import picture_html
from .pictures import UNREAD, PictureChoice, picture_settings
from .previews import previews_html

UNANSWERED = "The platform didn't answer. Your change is still in the form."


def _shown(s: Setting, values: Mapping[str, Any]) -> str:
    value = values.get(s.key)
    return control_value(s, s.default if value is None else value)


def kept_after_conflict(
    settings: list[Setting], form: Any, typed: Mapping[str, Any], stored: Mapping[str, Any]
) -> dict[str, Any]:
    """After a conflict, only the fields the user changed keep what they typed; the rest show
    what is saved now, so saving again never puts back a value someone else just changed. A
    field changed if it differs from the value the form was built from (its `was.<key>`); a post
    without one (an older page) keeps what was typed."""
    out = dict(typed)
    for s in settings:
        was = form.get(f"was.{s.key}")
        if was is not None and control_value(s, typed.get(s.key)) == was:
            out[s.key] = stored.get(s.key)
    return out


def changes(settings: list[Setting], values: Mapping[str, Any], stored: Mapping[str, Any]) -> int:
    return sum(_shown(s, values) != _shown(s, stored) for s in settings)


def _fields(
    settings: list[Setting],
    values: Mapping[str, Any],
    stored: Mapping[str, Any],
    pictures: PictureChoice,
) -> str:
    """The group's fields in order; two numbers in a row share it, as the sheet pairs them."""
    out: list[str] = []
    pair: list[str] = []
    for s in settings:
        if s.format == "picture":
            field = picture_html(s, values.get(s.key), stored.get(s.key), pictures)
        else:
            field = field_html(s, values.get(s.key), stored.get(s.key))
        # A field with its timing strip takes the row alone (r5-08a), the strip beside it.
        if s.type in ("integer", "number") and not s.strip:
            pair.append(field)
            if len(pair) == 2:
                out.append(f'<div class="lanstage-form__row">{"".join(pair)}</div>')
                pair = []
            continue
        out.extend(pair)
        pair = []
        out.append(field)
    return "".join(out + pair)


def failure(settings: list[Setting], exc: KitError) -> str:
    """Why a save failed, in words: a setting by its label as the form shows it, never its key
    (UX audit A2)."""
    if isinstance(exc, VersionConflict):
        return (
            "Someone else saved these settings while you were editing. Your changes are still "
            "in the form: check them and save again."
        )
    if exc.code == "missing_right":  # tenants', for the event's time zone (#891)
        return "Only the event's admins can change this. Your change is still in the form."
    message = exc.message
    for s in settings:
        if message.startswith(f"{s.key} "):
            message = label_parts(s)[0] + message.removeprefix(s.key)
            break
    return f"{message[:1].upper()}{message[1:]}. Your change is still in the form."


def settings_form(
    settings: list[Setting],
    groups: list[Group],
    values: Mapping[str, Any],
    stored: Mapping[str, Any],
    version: int,
    href: str,
    *,
    saved: bool = False,
    failed: str = "",
    body: str | None = None,
    read_only: str | None = None,
    pictures: PictureChoice = UNREAD,
) -> str:
    """`values` are what the fields hold (the saved values, or a failed save's), `stored` what
    is saved; `href` is the form's own page, where Undo goes without the script. `body` stands in
    for the group cards where a page lays its fields out itself (Health's Alert settings).
    `read_only`, for a reader who may not change them (#746): the line said instead of the save
    bar, the fields shown disabled. `pictures` are what a picture setting's field offers."""
    by_key = {s.key: s for s in settings}
    cards = (
        body
        if body is not None
        else "".join(
            f'<section class="lanstage-card"><h2 class="lanstage-card__title">{esc(g.label)}</h2>'
            + (f'<p class="lanstage-card__desc">{esc(g.description)}</p>' if g.description else "")
            + '<div class="lanstage-form">'
            + _fields([by_key[k] for k in g.keys], values, stored, pictures)
            + "</div></section>"
            for g in groups
        )
    )
    previews = tuple(p for g in groups for p in g.previews)
    # Saved and a change are never shown together (sheet 4): the script hides Saved at the first
    # edit, and keeps the unanswered notice for a save that never reached the platform.
    notices = (
        f"<div data-lanstage-saved>{notice('ok', 'Saved', 'The change applies now.')}</div>"
        if saved
        else ""
    )
    if failed:
        notices += f"<div data-lanstage-failed>{notice('down', "Couldn't save", failed)}</div>"
    notices += (
        f"<div data-lanstage-unanswered hidden>{notice('down', "Couldn't save", UNANSWERED)}</div>"
    )
    # The values the form is built from, posted back so a conflict can tell what the user changed
    # (kept_after_conflict); the controls' data-lanstage-was hold the same words for settings.js.
    bases = "".join(
        f'<input type=hidden name="was.{esc(s.key)}" value="{esc(_shown(s, stored))}">'
        for s in settings
    )
    n = changes(settings, values, stored)
    words = f"{n} {'change' if n == 1 else 'changes'} not saved" if n else "Not saved yet"
    bar = (
        '<div class="lanstage-savebar" data-lanstage-savebar>'
        f'<span class="lanstage-savebar__text" data-lanstage-count>{words}</span>'
        f'<a class="lanstage-button lanstage-button--ghost" href="{esc(href)}" data-lanstage-undo>'
        "Undo</a>"
        '<button class="lanstage-button lanstage-button--primary" data-lanstage-save>'
        f"{'Save again' if failed else 'Save'}</button></div>"
    )
    if read_only is not None:
        # Said first, as a long form's foot is far away; one disabled fieldset makes every control
        # read only at once; no bar and no script, so nothing offers a save the server refuses.
        form = (
            f'<form class="lanstage-settings">{notice("info", "Read only", read_only)}'
            f'<fieldset class="lanstage-settings__fields" disabled>{cards}</fieldset></form>'
        )
        if previews:
            form = f'<div class="lanstage-settings-layout">{form}{previews_html(previews)}</div>'
        return form
    form = (
        '<form method=post class="lanstage-settings" data-lanstage-settings>'
        f"<input type=hidden name=settings_version value={version}>{bases}{notices}{cards}{bar}"
        "</form>"
    )
    if previews:
        # What the hall sees in the page's right column, beside the whole form (r5-08a).
        form = f'<div class="lanstage-settings-layout">{form}{previews_html(previews)}</div>'
    scripts = f'<script src="{BASE}/static/settings.js" defer></script>'
    if picture_settings(settings):
        scripts += f'<script src="{BASE}/static/picture.js" defer></script>'
    return form + scripts


def has_previews(groups: list[Group]) -> bool:
    """A form with what the hall sees beside it needs the page's full width."""
    return any(g.previews for g in groups)
