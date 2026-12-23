"""What the Event profile pages draw (profile_pages.py): the three actions (save, load, start from
the demo), the loaded profile, the setup's history, the copies saved before a load, and the
question before a load, as the admin control room brief's sheet 09 draws them (#748, #1520,
U8 A)."""

from __future__ import annotations

from lanstage_kit import KitError
from lanstage_kit.ui import esc, icon, notice

from .pages import BASE
from .profile_changes import KEPT, KEPT_PUBLISHED

DOWNLOAD = '<a class="lanstage-button lanstage-button--secondary" href="/api/admin/profile" '
DOWNLOAD += f'download="profile.zip">{icon("download")}'
UNLOADABLE = "The profile in the event folder can't be loaded"
SAVED_FIRST = "Saved first: a copy of today's setup."
# The event folder's save, when this load replaces the folder and the save would be lost (#1528).
SAVED_BOTH = "Saved first: a copy of today's setup, and one of the save in the event folder."
SAVED_FOLDER = "Saved first: a copy of the save in the event folder."
COPY_FAILED = "Couldn't save a copy first"
SMALL = "lanstage-button lanstage-button--secondary lanstage-button--sm"
# The three actions' buttons as sheet 09 A draws them: Save the primary one, the loads, which ask
# first, plain.
ASKS = "lanstage-button lanstage-button--secondary"
NO_DEMO = "The demo event isn't in this install."
# The history's words for what happened (the store's `what`).
DONE = {"saved": "Saved", "loaded": "Loaded", "demo": "Started from the demo"}


def loaded_card(name: str, by: str, modules: int, zone: str) -> str:
    """What is in use, when and by whom it was loaded, and the way to take it along."""
    return (
        '<section class="lanstage-card"><h2 class="lanstage-card__title">Loaded</h2>'
        f'<p class="lanstage-card__desc">{esc(name)}{esc(by)}</p>'
        f'<dl class="lanstage-dl"><dt>Modules</dt><dd>{modules}</dd>'
        f"<dt>Time zone</dt><dd>{esc(zone)}</dd></dl>"
        f'<div class="lanstage-cluster">{DOWNLOAD}Download this profile</a></div></section>'
    )


def _action(title: str, desc: str, body: str) -> str:
    """One of the three equal cards: what it does, then its buttons, at one height in each."""
    return (
        f'<section class="lanstage-card"><h2 class="lanstage-card__title">{esc(title)}</h2>'
        f'<p class="lanstage-card__desc">{esc(desc)}</p>{body}</section>'
    )


def _hint(text: str) -> str:
    return f'<p class="lanstage-muted lanstage-small">{esc(text)}</p>'


def actions(
    last_saved: str | None,
    loaded: bool,
    folder: str | None,
    problem: KitError | None,
    again: bool,
    demo: bool,
) -> str:
    """Save, Load and Start from the demo as equal cards, stacked on a phone (sheet 09 A and B).
    `last_saved` is "today 17:40 by Mira", or None before the first save; `loaded` whether a
    profile is in use, which a save needs and a load first copies; `demo` whether the install
    holds the demo event."""
    save = (
        f'<form method=post action="{BASE}/profile/save"><button class="lanstage-button '
        'lanstage-button--primary">Save now</button></form>'
        if loaded
        else _hint("Nothing to save until a profile is loaded.")
    ) + (_hint(f"Last saved {last_saved}") if last_saved else "")
    # A broken folder profile says why, so Upload stays the way out (no silent "no profile").
    broken = notice("down", UNLOADABLE, problem.message) if problem else ""
    from_folder = (
        f'<a class="{ASKS}" href="{BASE}/profile/load">'
        f"Load the {esc(folder)} profile{' again' if again else ''}…</a>"
        if folder
        else ""
    )
    first = " A copy of today's setup is saved first." if loaded else ""
    asks = _hint(f"Shows what it replaces first.{first}")
    load = (
        f'{broken}<div class="lanstage-cluster"><a class="{ASKS}" '
        f'href="{BASE}/profile/upload">Upload a profile…</a>{from_folder}</div>{asks}'
    )
    use = (
        f'<div class="lanstage-cluster"><a class="{ASKS}" href="{BASE}/profile/demo">'
        f"Use the demo…</a></div>{asks}"
        if demo
        else _hint(NO_DEMO)
    )
    return (
        '<div class="lanstage-grid lanstage-profile-actions">'
        + _action("Save this event", "Keep a copy in the event folder before a big change.", save)
        + _action("Load a profile", "Replace this setup with one from a file.", load)
        + _action("Start from the demo", "A full example event to try things on.", use)
        + "</div>"
    )


def history_card(rows: list[tuple[str, str, str, str]]) -> str:
    """What happened to the setup, newest first: (when, what, who, which profile). On a phone
    the who and the profile go under the what."""
    if not rows:
        table = _hint("Nothing saved or loaded yet.")
    else:
        body = "".join(
            f'<tr><td class="lanstage-num">{esc(at)}</td><td>{esc(DONE.get(what, what))}'
            '<span class="lanstage-show-phone"><span class="lanstage-table__sub">'
            f"{esc(name)} · {esc(who)}</span></span></td>"
            f'<td class="lanstage-hide-phone">{esc(who)}</td>'
            f'<td class="lanstage-hide-phone">{esc(name)}</td></tr>'
            for at, what, who, name in rows
        )
        table = (
            '<div class="lanstage-card lanstage-card--flush"><table class="lanstage-table">'
            '<thead><tr><th>When</th><th>What</th><th class="lanstage-hide-phone">Who</th>'
            '<th class="lanstage-hide-phone">Profile</th></tr></thead>'
            f"<tbody>{body}</tbody></table></div>"
        )
    return (
        '<section aria-labelledby="lanstage-history"><h2 class="lanstage-card__title" '
        f'id="lanstage-history">History</h2>{table}</section>'
    )


def copies_card(rows: list[tuple[str, str, str, str, bool]]) -> str:
    """The copies saved before a load, newest first: (id, when, who, before what, whether it is
    the event folder's save rather than today's setup); nothing while there is none."""
    if not rows:
        return ""
    items = "".join(
        f'<li class="lanstage-list__row"><div class="lanstage-list__main">'
        f'<p class="lanstage-list__title">{esc(at)} · {esc(who)}</p>'
        f'<p class="lanstage-list__meta">{_of(folder)}{esc(before)}</p>'
        f'<div class="lanstage-cluster lanstage-list__actions"><form method=post '
        f'action="{BASE}/profile/copies/{cid}">'
        f'<button class="{SMALL}">Load…</button></form><a class="{SMALL}" '
        f'href="{BASE}/profile/copies/{cid}/download">{icon("download")}Download</a></div>'
        "</div></li>"
        for cid, at, who, before, folder in rows
    )
    return (
        '<section aria-labelledby="lanstage-copies"><h2 class="lanstage-card__title" '
        'id="lanstage-copies">Saved before a load</h2><div class="lanstage-card '
        f'lanstage-card--flush"><ul class="lanstage-list">{items}</ul></div></section>'
    )


def _of(folder: bool) -> str:
    return "The save in the event folder, before loading " if folder else "Before loading "


def _replaced(rows: list[tuple[str, str]]) -> str:
    if not rows:
        return "<p>Nothing: this setup already matches the profile.</p>"
    items = "".join(
        '<li class="lanstage-list__row"><div class="lanstage-list__main">'
        f'<p class="lanstage-list__title">{esc(part)}</p>'
        f'<p class="lanstage-list__meta">{esc(what)}</p></div></li>'
        for part, what in rows
    )
    return (
        "<p>It replaces these parts of the setup:</p>"
        f'<ul class="lanstage-list lanstage-dialog__parts">{items}</ul>'
    )


def ask(
    title: str,
    rows: list[tuple[str, str]],
    copied: bool,
    form: str,
    problem: str = "",
    folder: bool = False,
    published: bool = False,
) -> str:
    """The question before a load: what it replaces part by part, what it never touches (with
    `published`, the look published in Theming too), that today's setup (`copied`) and the event
    folder's save (`folder`) are saved first; the danger button last. `form` (hidden, so it takes
    no line) is what the button sends."""
    said = {(True, False): SAVED_FIRST, (True, True): SAVED_BOTH, (False, True): SAVED_FOLDER}
    saved = said.get((copied, folder))
    first = f'<p class="lanstage-muted lanstage-small">{esc(saved)}</p>' if saved else ""
    kept = f"{KEPT} {KEPT_PUBLISHED}" if published else KEPT
    return (
        f'{problem}<section class="lanstage-card lanstage-dialog" aria-labelledby="lanstage-ask">'
        f'<h2 class="lanstage-card__title" id="lanstage-ask">{esc(title)}</h2>{_replaced(rows)}'
        f"{notice('ok', 'Never touched:', kept)}{first}{form}"
        '<div class="lanstage-dialog__actions">'
        f'<a class="lanstage-button lanstage-button--secondary" href="{BASE}/profile">Cancel</a>'
        '<button class="lanstage-button lanstage-button--danger" form="lanstage-replace">'
        "Load and replace</button></div></section>"
    )


def upload_card(problem: str = "") -> str:
    """Choose a file; checking it changes nothing, and the next step names what it replaces."""
    return (
        f'{problem}<section class="lanstage-card" aria-labelledby="lanstage-upload">'
        '<h2 class="lanstage-card__title" id="lanstage-upload">Upload a profile</h2>'
        '<p class="lanstage-card__desc">Nothing changes yet: the next step names what the file '
        "would replace, and loads it only when you say so.</p>"
        f'<form method=post action="{BASE}/profile/upload/check" enctype="multipart/form-data" '
        'class="lanstage-form"><div class="lanstage-field">'
        '<label class="lanstage-field__label" for="lanstage-field-profile">Profile file</label>'
        '<input class="lanstage-input" type=file name=profile id="lanstage-field-profile" '
        'accept=".zip,application/zip" required><p class="lanstage-field__hint">A zip with '
        "profile.yaml and its assets, as Download makes it.</p></div>"
        '<div class="lanstage-cluster"><a class="lanstage-button lanstage-button--secondary" '
        f'href="{BASE}/profile">Cancel</a><button class="lanstage-button '
        'lanstage-button--primary">Check the file</button></div></form></section>'
    )
