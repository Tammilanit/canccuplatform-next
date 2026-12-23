"""What the Event profile pages draw (profile_pages.py): the loaded profile, the ways to replace it,
the copies saved before a load, and the question before a load, as the admin control room brief's
sheet 09 C draws it (#748, U8 A)."""

from __future__ import annotations

from lanstage_kit import KitError
from lanstage_kit.ui import esc, icon, notice

from .pages import BASE
from .profile_changes import KEPT

DOWNLOAD = '<a class="lanstage-button lanstage-button--secondary" href="/api/admin/profile" '
DOWNLOAD += f'download="profile.zip">{icon("download")}'
UNLOADABLE = "The profile in the event folder can't be loaded"
SAVED_FIRST = "Saved first: a copy of today's setup."
COPY_FAILED = "Couldn't save a copy first"
SMALL = "lanstage-button lanstage-button--secondary lanstage-button--sm"


def loaded_card(name: str, by: str, modules: int, zone: str, saved: str) -> str:
    """What is in use, when and by whom it was loaded, and the way to take it along."""
    return (
        '<section class="lanstage-card"><h2 class="lanstage-card__title">Loaded</h2>'
        f'<p class="lanstage-card__desc">{esc(name)}{esc(by)}</p>'
        f'<dl class="lanstage-dl"><dt>Modules</dt><dd>{modules}</dd>'
        f"<dt>Time zone</dt><dd>{esc(zone)}</dd></dl>"
        f'<div class="lanstage-cluster">{DOWNLOAD}Download this profile</a>{saved}</div></section>'
    )


def replace_card(folder: str | None, problem: KitError | None, again: bool, copied: bool) -> str:
    # A broken folder profile says why, so Upload stays the way out (no silent "no profile").
    broken = notice("down", UNLOADABLE, problem.message) if problem else ""
    load = (
        f'<a class="lanstage-button lanstage-button--danger-ghost" href="{BASE}/profile/load">'
        f"Load the {esc(folder)} profile{' again' if again else ''}…</a>"
        if folder
        else ""
        if problem
        else '<p class="lanstage-muted lanstage-small">'
        "The event folder holds no profile to load.</p>"
    )
    first = " A copy of today's setup is saved first." if copied else ""
    return (
        '<section class="lanstage-card"><h2 class="lanstage-card__title">Replace with another '
        f'profile</h2><p class="lanstage-card__desc">Replaces settings and look.{esc(first)} Run '
        f"of show and people stay. Both ask first.</p>{broken}"
        f'<div class="lanstage-cluster">{load}<a class="lanstage-button '
        'lanstage-button--danger-ghost" '
        f'href="{BASE}/profile/upload">Upload a profile…</a></div></section>'
    )


def copies_card(rows: list[tuple[str, str, str, str]]) -> str:
    """The copies saved before a load, newest first: (id, when, who, before what); nothing
    while there is none."""
    if not rows:
        return ""
    items = "".join(
        f'<li class="lanstage-list__row"><div class="lanstage-list__main">'
        f'<p class="lanstage-list__title">{esc(at)} · {esc(who)}</p>'
        f'<p class="lanstage-list__meta">Before loading {esc(before)}</p>'
        f'<div class="lanstage-cluster lanstage-list__actions"><form method=post '
        f'action="{BASE}/profile/copies/{cid}">'
        f'<button class="{SMALL}">Load…</button></form><a class="{SMALL}" '
        f'href="{BASE}/profile/copies/{cid}/download">{icon("download")}Download</a></div>'
        "</div></li>"
        for cid, at, who, before in rows
    )
    return (
        '<section aria-labelledby="lanstage-copies"><h2 class="lanstage-card__title" '
        'id="lanstage-copies">Saved before a load</h2><div class="lanstage-card '
        f'lanstage-card--flush"><ul class="lanstage-list">{items}</ul></div></section>'
    )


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


def ask(title: str, rows: list[tuple[str, str]], copied: bool, form: str, problem: str = "") -> str:
    """The question before a load: what it replaces part by part, what it never touches, that
    today's setup is saved first; the danger button last. `form` (hidden, so it takes no line)
    is what the button sends."""
    first = f'<p class="lanstage-muted lanstage-small">{esc(SAVED_FIRST)}</p>' if copied else ""
    return (
        f'{problem}<section class="lanstage-card lanstage-dialog" aria-labelledby="lanstage-ask">'
        f'<h2 class="lanstage-card__title" id="lanstage-ask">{esc(title)}</h2>{_replaced(rows)}'
        f"{notice('ok', 'Never touched:', KEPT)}{first}{form}"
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
