"""A picture setting's field (`format: picture`, #1707; drawings setting-1280, pick-1280 and
pick-390 in docs/briefs/step-14-hardening/): the chosen picture with its name, Change and Remove,
or "Choose a picture"; Change opens the picker of the event's pictures, a dialog on a PC and a
sheet from the foot on a phone, with search, Upload and "Use this picture".

The form's value is a plain `<select>` of the pictures by name, which is the whole field without
scripts; static/picture.js hides it, shows the picture and the picker instead, and sets the select,
so settings.js counts and saves it like any control."""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

from lanstage_kit.ui import esc, icon, icon_button

from .declarations import Setting
from .forms import label_parts
from .pictures import PictureChoice

GONE = "This picture is gone"
UNKNOWN = "The chosen picture"
SILENT = "The pictures can't be read just now; the setting keeps the one it has."
UPLOAD_URL = "/api/screen/assets"


def _named(choice: PictureChoice, asset_id: str) -> tuple[str, bool]:
    """An id's words in the list, and whether its picture can be shown."""
    name = choice.name(asset_id)
    if name is not None:
        return name, True
    return (UNKNOWN if choice.pictures is None else GONE), False


def _option(value: str, words: str, selected: bool, shown: bool = True) -> str:
    marks = (" selected" if selected else "") + ("" if shown else " data-lanstage-no-thumb")
    return f'<option value="{esc(value)}"{marks}>{esc(words)}</option>'


def _select(s: Setting, fid: str, value: str, was: str, choice: PictureChoice) -> str:
    options = [_option("", "No picture", value == "")]
    listed = [p.id for p in choice.pictures or ()]
    options += [_option(p.id, p.title, p.id == value) for p in choice.pictures or ()]
    # The value and the saved one stay choosable when the list lacks them, so the form keeps
    # them, and Undo can put the saved one back.
    for extra in dict.fromkeys(v for v in (value, was) if v and v not in listed):
        words, shown = _named(choice, extra)
        options.append(_option(extra, words, extra == value, shown))
    return (
        f'<select class="lanstage-input" id={fid} name={esc(s.key)}'
        f' data-lanstage-was="{esc(was)}" data-lanstage-picture-select>{"".join(options)}</select>'
    )


def _view(fid: str, value: str, choice: PictureChoice) -> str:
    """The chosen picture as the script shows it, drawn for the value it starts with; picture.js
    keeps it in step with the select."""
    words, shown = _named(choice, value) if value else ("", False)
    src = f' src="{esc(choice.href)}/{esc(quote(value, safe=""))}"' if shown else " hidden"
    return (
        f'<div class="lanstage-picture" data-lanstage-picture-view hidden role="group"'
        f' aria-labelledby="{fid}-label">'
        f'<img class="lanstage-picture__thumb" alt=""{src} data-lanstage-picture-thumb>'
        '<div class="lanstage-picture__about">'
        f'<p class="lanstage-picture__name" id="{fid}-name" data-lanstage-picture-name'
        f"{'' if value else ' hidden'}>{esc(words)}</p>"
        '<div class="lanstage-picture__actions">'
        '<button type=button class="lanstage-button lanstage-button--secondary"'
        f' aria-haspopup="dialog" aria-describedby="{fid}-name" data-lanstage-picture-open>'
        f"{'Change' if shown else 'Choose a picture'}</button>"
        '<button type=button class="lanstage-button lanstage-button--ghost"'
        f' aria-describedby="{fid}-name" data-lanstage-picture-remove{"" if value else " hidden"}>'
        "Remove</button></div></div></div>"
    )


def _tile(href: str, asset_id: str, title: str) -> str:
    return (
        '<button type=button class="lanstage-picker__tile" aria-pressed="false"'
        f' data-lanstage-picker-tile data-id="{esc(asset_id)}" data-name="{esc(title)}">'
        f'<img class="lanstage-picker__img" src="{esc(href)}/{esc(quote(asset_id, safe=""))}"'
        f' alt="" loading=lazy><span class="lanstage-picker__label">{esc(title)}</span></button>'
    )


def _picker(fid: str, choice: PictureChoice) -> str:
    """The picker; its tiles and Upload post nothing, so the form saves only the select."""
    pictures = choice.pictures or ()
    upload = (
        '<label class="lanstage-button lanstage-button--secondary lanstage-picker__upload"'
        f" data-lanstage-picture-upload>{icon('plus')}Upload"
        '<input class="lanstage-picker__file" type=file accept="image/*"'
        f' data-lanstage-picker-file data-url="{UPLOAD_URL}"></label>'
        if choice.upload
        else ""
    )
    empty = "No pictures in Content yet." if not pictures else "No picture has that name."
    return (
        f'<dialog class="lanstage-picker" aria-labelledby="{fid}-title" data-lanstage-picker>'
        '<div class="lanstage-picker__head">'
        f'<h2 class="lanstage-card__title" id="{fid}-title">Choose a picture</h2>'
        f"{icon_button('close', 'Close', attrs='data-lanstage-picker-close')}</div>"
        '<div class="lanstage-picker__tools"><span class="lanstage-picker__search">'
        f"{icon('search')}"
        '<input class="lanstage-input" type=search placeholder="Search pictures"'
        ' aria-label="Search pictures" autocomplete=off data-lanstage-picker-search></span>'
        f"{upload}</div>"
        '<p class="lanstage-picker__status" role="status" data-lanstage-picker-status></p>'
        '<div class="lanstage-grid lanstage-grid--small lanstage-picker__grid" role="group"'
        f' aria-label="Pictures" data-lanstage-picker-grid>'
        f"{''.join(_tile(choice.href, p.id, p.title) for p in pictures)}</div>"
        f'<p class="lanstage-field__hint" data-lanstage-picker-empty'
        f"{'' if not pictures else ' hidden'}>{esc(empty)}</p>"
        '<div class="lanstage-picker__actions">'
        # Disabled until a tile is picked; picture.js lets it go (#1717).
        '<button type=button class="lanstage-button lanstage-button--primary"'
        " data-lanstage-picker-use disabled>Use this picture</button>"
        '<button type=button class="lanstage-button lanstage-button--ghost"'
        " data-lanstage-picker-cancel>Cancel</button></div></dialog>"
    )


def _read_only(s: Setting, fid: str, value: str) -> str:
    """For a reader without the write right nothing of Screen's is read (#1707): the field says
    only whether a picture is chosen."""
    words = "A picture is chosen." if value else "No picture."
    return (
        f'<div class="lanstage-field"><span class="lanstage-field__label" id="{fid}-label">'
        f"{esc(label_parts(s)[0])}</span><p>{words}</p>"
        f'<p class="lanstage-field__hint">{esc(s.help)}</p></div>'
    )


def picture_html(s: Setting, value: Any, was: Any, choice: PictureChoice) -> str:
    """`value` is what the field holds, `was` what is saved (None: the default)."""
    fid = f"lanstage-field-{esc(s.key)}"
    value = str(s.default or "") if value is None else str(value)
    was = str(s.default or "") if was is None else str(was)
    if not choice.readable:
        return _read_only(s, fid, value)
    was_words = f"Was {_named(choice, was)[0]}." if was else "Was no picture."
    hidden = "" if value != was else " hidden"
    hint = " ".join(filter(None, (s.help, SILENT if choice.pictures is None else "")))
    return (
        f'<div class="lanstage-field lanstage-picture-field" data-lanstage-picture'
        f' data-href="{esc(choice.href)}">'
        f'<label class="lanstage-field__label" id="{fid}-label" for={fid}>'
        f"{esc(label_parts(s)[0])}</label>"
        f"{_select(s, fid, value, was, choice)}{_view(fid, value, choice)}"
        f'<p class="lanstage-field__hint" data-lanstage-was-hint{hidden}>{esc(was_words)}</p>'
        f'<p class="lanstage-field__hint">{esc(hint)}</p>{_picker(fid, choice)}</div>'
    )
