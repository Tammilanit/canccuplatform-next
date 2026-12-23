"""The Event profile pages (docs/design/mockups.html, sheet 4): what is loaded and Download, and the
two ways to replace it, Load from the event folder and Upload, each asking first. The question
names, part by part, what the load replaces and what it never touches (#748; the admin control
room brief, sheet 09 C, U8); an upload is checked and kept aside until it is confirmed."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

from lanstage_kit import KitError
from lanstage_kit.rights import Session
from lanstage_kit.ui import empty_state, esc, icon, notice
from starlette.datastructures import FormData, UploadFile
from starlette.requests import Request
from starlette.responses import RedirectResponse, Response
from starlette.routing import Route
from starlette.types import Message

from . import profile as prof
from .auth import Auth
from .auth_routes import Need
from .event_zone import EventZone
from .pages import BASE, event_of, page
from .profile_changes import KEPT
from .profile_stage import Stage, StagedGone, digest, what_it_replaces
from .service import Service, SettingsGuard
from .settings_view import when

DOWNLOAD = '<a class="lanstage-button lanstage-button--secondary" href="/api/admin/profile" '
DOWNLOAD += f'download="profile.zip">{icon("download")}'
UNLOADABLE = "The profile in the event folder can't be loaded"
# What an upload form carries beside its file (boundaries, part headers): far under this.
FORM_SLACK = 64 * 1024


async def capped_body(request: Request, limit: int) -> bytes:
    """The request's body, refused once it passes `limit`: on Content-Length when the client
    says it, else counted as it arrives, so an oversized profile is never parsed or held whole."""
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > limit:
        raise prof.ProfileInvalid("profile zip is too large")
    chunks: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > limit:
            raise prof.ProfileInvalid("profile zip is too large")
        chunks.append(chunk)
    return b"".join(chunks)


def _replayed(request: Request, body: bytes) -> Request:
    """The request again, with its body already read, so its form can be parsed from it."""

    async def receive() -> Message:
        return {"type": "http.request", "body": body, "more_body": False}

    return Request(request.scope, receive)


def _loaded_card(name: str, by: str, modules: int, zone: str, saved: str) -> str:
    """What is in use, when and by whom it was loaded, and the way to take it along."""
    return (
        '<section class="lanstage-card"><h2 class="lanstage-card__title">Loaded</h2>'
        f'<p class="lanstage-card__desc">{esc(name)}{esc(by)}</p>'
        f'<dl class="lanstage-dl"><dt>Modules</dt><dd>{modules}</dd>'
        f"<dt>Time zone</dt><dd>{esc(zone)}</dd></dl>"
        f'<div class="lanstage-cluster">{DOWNLOAD}Download this profile</a>{saved}</div></section>'
    )


def _replace_card(folder: str | None, problem: KitError | None, again: bool) -> str:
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
    return (
        '<section class="lanstage-card"><h2 class="lanstage-card__title">Replace with another '
        'profile</h2><p class="lanstage-card__desc">Replaces settings and look, and can\'t be '
        f"undone. Run of show and people stay. Both ask first.</p>{broken}"
        f'<div class="lanstage-cluster">{load}<a class="lanstage-button '
        'lanstage-button--danger-ghost" '
        f'href="{BASE}/profile/upload">Upload a profile…</a></div></section>'
    )


def _is_loaded(record: dict[str, Any] | None, folder: str | None) -> bool:
    """Whether the folder's profile is the one in use, so loading it is "again"."""
    return record is not None and folder is not None and str(record.get("name")) == folder


def _replaced(rows: list[tuple[str, str]]) -> str:
    if not rows:
        return "<p>Nothing: this setup already matches the profile.</p>"
    items = "".join(f"<dt>{esc(part)}</dt><dd>{esc(what)}</dd>" for part, what in rows)
    return f'<p>It replaces these parts of the setup:</p><dl class="lanstage-dl">{items}</dl>'


def _ask(
    title: str, rows: list[tuple[str, str]], loaded: bool, form: str, problem: str = ""
) -> str:
    """The question before a load: what it replaces part by part, what it never touches, no
    undo; the danger button last."""
    undo = "There is no undo. Download the current profile first if you may want it back."
    download = f"{DOWNLOAD}Download current profile</a>" if loaded else ""
    return (
        f'{problem}<section class="lanstage-card lanstage-dialog" aria-labelledby="lanstage-ask">'
        f'<h2 class="lanstage-card__title" id="lanstage-ask">{esc(title)}</h2>{_replaced(rows)}'
        f"<p><strong>Never touched:</strong> {esc(KEPT)}</p>"
        f'<p class="lanstage-muted lanstage-small">{undo if loaded else "There is no undo."}</p>'
        f'{form}<div class="lanstage-dialog__actions lanstage-dialog__actions--stack">{download}'
        f'<a class="lanstage-button lanstage-button--secondary" href="{BASE}/profile">Cancel</a>'
        '<button class="lanstage-button lanstage-button--danger" form="lanstage-replace">'
        "Load and replace</button></div></section>"
    )


def _upload_card(problem: str = "") -> str:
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


async def _file(form: FormData) -> bytes:
    file = form.get("profile")
    if not isinstance(file, UploadFile):
        raise KitError("choose a profile file", status=400, code="profile_invalid")
    # The body's cap leaves room for the form's own parts; the file has its own.
    if file.size is not None and file.size > prof.MAX_ZIP_BYTES:
        raise prof.ProfileInvalid("profile zip is too large")
    return await file.read()


def profile_routes(
    service: Service,
    auth: Auth,
    need: Need,
    zone: EventZone,
    guard: Callable[[Session], SettingsGuard],
) -> list[Route]:
    """`zone` is the event record's time zone, which a profile's `admin.timezone` is (#891);
    `guard` what of a profile's alert settings the person who loads it may store."""

    async def ask_page(
        request: Request, session: Session, body: str, status: int = 200
    ) -> Response:
        return await page(
            request,
            "Event profile",
            body,
            status,
            session=session,
            current="profile",
            narrow=True,
            crumb=(f"{BASE}/profile", "Event profile"),
            description_html="Check what a load or an upload replaces before anything changes.",
        )

    async def profile_page(request: Request) -> Response:
        session = await need(request, "admin.profile.read")
        message = request.query_params.get("message", "")
        warns = request.query_params.getlist("warn")
        notes = notice("ok", message) if message else ""
        if warns:
            notes += notice("warn", "Loaded with warnings", "; ".join(warns))
        record = await service.store.get_profile()
        saved = (
            f'<form method=post action="{BASE}/profile/save"><button class="lanstage-button '
            'lanstage-button--ghost">Save to the event folder</button></form>'
        )
        if record is None:
            in_use = empty_state("box", "Nothing loaded yet", "Load a profile or upload one.")
        else:
            loaded = await service.store.profile_loaded()
            # The event's zone (contracts/tenants.md), for the card's row and its moment alike.
            event = await event_of(request)
            zone = event.time_zone if event else "UTC"
            by = ""
            if loaded is not None:
                names = {u.id: u.name for u, _ in await auth.users()}
                # A session from elsewhere (CI's stub) is not among admin's users: it names itself.
                names.setdefault(session.user_id, session.user_name)
                moment = when(loaded[0], datetime.now(UTC), zone)
                by = f" · {moment} by {names.get(loaded[1], 'someone')}"
            in_use = _loaded_card(str(record["name"]), by, len(record["modules"]), zone, saved)
        folder, problem = await service.folder_profile()
        return await page(
            request,
            "Event profile",
            notes + in_use + _replace_card(folder, problem, _is_loaded(record, folder)),
            session=session,
            current="profile",
            narrow=True,
            description_html="The event's name, modules, settings and look, as one file.",
        )

    stage = Stage(service)

    async def question(
        request: Request, session: Session, title: str, directory: Path, form: str, problem: str
    ) -> str:
        loaded = await asyncio.to_thread(prof.read_profile_dir, directory, service.validator)
        rows = await what_it_replaces(
            service,
            directory,
            loaded.document,
            await zone.read(request),
            session.has("admin.alerts.write"),
        )
        current = await service.store.get_profile() is not None
        return _ask(title, rows, current, form, problem)

    async def ask_load(request: Request, problem: str = "", status: int = 200) -> Response:
        session = await need(request, "admin.profile.write")
        folder, broken = await service.folder_profile()
        if broken is not None:
            raise broken
        if folder is None:
            raise KitError("the event folder holds no profile", status=404, code="not_found")
        again = _is_loaded(await service.store.get_profile(), folder)
        # The question's fingerprint: the confirm loads only the profile it named.
        mark = await asyncio.to_thread(digest, service.event_dir)
        form = (
            f'<form method=post action="{BASE}/profile/load" id="lanstage-replace">'
            f'<input type=hidden name="digest" value="{mark}"></form>'
        )
        title = f"Load the {folder} profile{' again' if again else ''}?"
        body = await question(request, session, title, service.event_dir, form, problem)
        return await ask_page(request, session, body, status)

    async def ask_upload(request: Request) -> Response:
        session = await need(request, "admin.profile.write")
        return await ask_page(request, session, _upload_card())

    async def refused_upload(
        request: Request, session: Session, exc: KitError, status: int
    ) -> Response:
        problem = notice("down", "Couldn't load that file", exc.message)
        return await ask_page(request, session, _upload_card(problem), status)

    async def check_upload(request: Request) -> Response:
        session = await need(request, "admin.profile.write")
        try:
            raw = await capped_body(request, prof.MAX_ZIP_BYTES + FORM_SLACK)
            async with _replayed(request, raw).form() as form:
                data = await _file(form)
            token, directory, loaded = await stage.put(data)
        except KitError as exc:
            if exc.status != 400:
                raise
            return await refused_upload(request, session, exc, 400)
        form_ = (
            f'<form method=post action="{BASE}/profile/upload" id="lanstage-replace">'
            f'<input type=hidden name="staged" value="{token}"></form>'
        )
        title = f"Upload the {loaded.document['name']} profile?"
        body = await question(request, session, title, directory, form_, "")
        return await ask_page(request, session, body)

    async def upload(request: Request) -> Response:
        session = await need(request, "admin.profile.write")
        token = str((await request.form()).get("staged", ""))
        try:
            result = await stage.load(
                token, session.user_id, lambda z: zone.save(request, z), guard(session)
            )
        except StagedGone:
            gone = KitError("That file is no longer waiting. Choose it again.")
            return await refused_upload(request, session, gone, 409)
        except KitError as exc:
            if exc.status != 400:
                raise
            return await refused_upload(request, session, exc, 400)
        query = urlencode([("message", f"Loaded {result['name']}")])
        return RedirectResponse(f"{BASE}/profile?{query}", status_code=303)

    async def profile_save(request: Request) -> Response:
        session = await need(request, "admin.profile.write")
        result = await service.save_profile(session.user_id, await zone.read(request))
        query = urlencode([("message", f"Saved {result['name']}")])
        return RedirectResponse(f"{BASE}/profile?{query}", status_code=303)

    async def profile_load(request: Request) -> Response:
        session = await need(request, "admin.profile.write")
        asked = str((await request.form()).get("digest", ""))
        folder = service.event_dir / "profile.yaml"
        if asked and folder.is_file() and asked != await asyncio.to_thread(digest, folder.parent):
            changed = notice(
                "warn",
                "The profile in the event folder changed since you looked",
                "Check what it replaces now.",
            )
            return await ask_load(request, changed, 409)
        result = await service.load_profile(
            session.user_id, lambda z: zone.save(request, z), guard(session)
        )
        query = urlencode(
            [("message", f"Loaded {result['name']}")] + [("warn", w) for w in result["warnings"]]
        )
        return RedirectResponse(f"{BASE}/profile?{query}", status_code=303)

    return [
        Route("/profile", profile_page),
        Route("/profile/save", profile_save, methods=["POST"]),
        Route("/profile/load", ask_load, methods=["GET"]),
        Route("/profile/load", profile_load, methods=["POST"]),
        Route("/profile/upload", ask_upload, methods=["GET"]),
        Route("/profile/upload", upload, methods=["POST"]),
        Route("/profile/upload/check", check_upload, methods=["POST"]),
    ]
