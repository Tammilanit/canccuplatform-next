"""The Event profile pages (the admin control room brief, sheet 09, U8 A): Save, Load (from the
event folder, or an upload) and Start from the demo, what is loaded and Download, and the setup's
history (#1520). Every load asks first: the question names, part by part, what the load replaces
and what it never touches (#748); an upload is checked and kept aside until it is confirmed. Each
load first saves today's setup as a copy (profile_copies.py), listed on the page to load back, and
one that replaces the event folder its save too, when that save would be lost (#1528)."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

from lanstage_kit import KitError
from lanstage_kit.rights import Session
from lanstage_kit.ui import empty_state, esc, notice, time_label
from starlette.datastructures import FormData, UploadFile
from starlette.requests import Request
from starlette.responses import FileResponse, RedirectResponse, Response
from starlette.routing import Route
from starlette.types import Message

from . import profile as prof
from .auth import Auth
from .auth_routes import Need
from .dev_seed import PARTS, SEED_ACTOR
from .event_zone import EventZone
from .pages import BASE, event_of, page
from .profile_copies import OF_FOLDER, Copies, CopyFailed
from .profile_stage import Stage, StagedGone, digest, what_it_replaces
from .profile_views import (
    COPY_FAILED,
    actions,
    ask,
    copies_card,
    history_card,
    loaded_card,
    upload_card,
)
from .service import Service, SettingsGuard
from .settings_view import when

# What an upload form carries beside its file (boundaries, part headers): far under this.
FORM_SLACK = 64 * 1024
# The History's lines; the "Last saved" line looks further back for the newest save.
HISTORY_SHOWN = 10
HISTORY_READ = 50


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


def _demo(folder: Path | None) -> Path | None:
    """The demo event's folder when the install holds its profile (Service.demo_dir)."""
    return folder if folder is not None and (folder / "profile.yaml").is_file() else None


def _is_loaded(record: dict[str, Any] | None, folder: str | None) -> bool:
    """Whether the folder's profile is the one in use, so loading it is "again"."""
    return record is not None and folder is not None and str(record.get("name")) == folder


async def _file(form: FormData) -> bytes:
    file = form.get("profile")
    if not isinstance(file, UploadFile):
        raise KitError("choose a profile file", status=400, code="profile_invalid")
    # The body's cap leaves room for the form's own parts; the file has its own.
    if file.size is not None and file.size > prof.MAX_ZIP_BYTES:
        raise prof.ProfileInvalid("profile zip is too large")
    return await file.read()


def _moment(at: datetime, zone: str) -> str:
    """ "today 17:40" or "Sat 21 Nov 17:40", in the event's time zone."""
    said = when(at, datetime.now(UTC), zone)
    return said if said.startswith("today") else f"{said} {time_label(at, zone)}"


def profile_routes(
    service: Service,
    auth: Auth,
    need: Need,
    zone: EventZone,
    guard: Callable[[Session], SettingsGuard],
) -> list[Route]:
    """`zone` is the event record's time zone, which a profile's `admin.timezone` is (#891);
    `guard` what of a profile's alert settings the person who loads it may store."""
    stage = Stage(service)
    copies = Copies(service)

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

    async def names(session: Session) -> dict[str, str]:
        found = {u.id: u.name for u, _ in await auth.users()}
        # A session from elsewhere (CI's stub) is not among admin's users: it names itself.
        found.setdefault(session.user_id, session.user_name)
        found.setdefault(SEED_ACTOR, "Dev seed")
        return found

    async def profile_page(request: Request) -> Response:
        session = await need(request, "admin.profile.read")
        message = request.query_params.get("message", "")
        warns = request.query_params.getlist("warn")
        notes = notice("ok", message) if message else ""
        if warns:
            notes += notice("warn", "Loaded with warnings", "; ".join(warns))
        record = await service.store.get_profile()
        # The event's zone (contracts/tenants.md), for the card's row and its moments alike.
        event = await event_of(request)
        zone_name = event.time_zone if event else "UTC"
        people = await names(session)
        if record is None:
            in_use = empty_state("box", "Nothing loaded yet", "Load a profile or upload one.")
        else:
            loaded = await service.store.profile_loaded()
            by = ""
            if loaded is not None:
                moment = when(loaded[0], datetime.now(UTC), zone_name)
                by = f" · {moment} by {people.get(loaded[1] or '', 'someone')}"
            in_use = loaded_card(str(record["name"]), by, len(record["modules"]), zone_name)
        folder, problem = await service.folder_profile()
        again = _is_loaded(record, folder)
        rows = [
            (
                c.id,
                _moment(c.at, zone_name),
                people.get(c.by or "", "someone"),
                c.before,
                c.of == OF_FOLDER,
            )
            for c in await copies.list()
        ]
        history = await service.store.profile_history(HISTORY_READ)
        lines = [
            (
                _moment(e.at, zone_name),
                e.what,
                people.get(e.actor_user_id or "", "someone"),
                e.profile_name,
            )
            for e in history[:HISTORY_SHOWN]
        ]
        save = next((e for e in history if e.what == "saved"), None)
        last_saved = (
            f"{_moment(save.at, zone_name)} by {people.get(save.actor_user_id or '', 'someone')}"
            if save
            else None
        )
        has_demo = _demo(service.demo_dir) is not None
        # Not narrow: the three actions sit side by side on a PC (sheet 09 A).
        return await page(
            request,
            "Event profile",
            notes
            + actions(last_saved, record is not None, folder, problem, again, has_demo)
            + in_use
            + history_card(lines)
            + copies_card(rows),
            session=session,
            current="profile",
            description_html="The event's name, modules, settings and look, as one file.",
        )

    async def question(
        request: Request, session: Session, title: str, directory: Path, form: str, problem: str
    ) -> str:
        loaded = await asyncio.to_thread(prof.read_profile_dir, directory, service.validator)
        now = await zone.read(request)
        may_alerts = session.has("admin.alerts.write")
        rows = await what_it_replaces(service, directory, loaded.document, now, may_alerts)
        # Nothing loaded yet: no setup to save as a profile, so no copy (profile_copies.py).
        copied = await service.store.get_profile() is not None
        # Load's `directory` is the event folder itself, which is then never at risk.
        folder = await copies.folder_at_risk(now, directory)
        return ask(title, rows, copied, form, problem, folder)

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
            f'<form method=post action="{BASE}/profile/load" id="lanstage-replace" hidden>'
            f'<input type=hidden name="digest" value="{mark}"></form>'
        )
        title = f"Load the {folder} profile{' again' if again else ''}?"
        body = await question(request, session, title, service.event_dir, form, problem)
        return await ask_page(request, session, body, status)

    async def demo_profile() -> tuple[Path, str]:
        """The demo event's folder and its profile's name; 404 when the install holds none."""
        demo = _demo(service.demo_dir)
        if demo is None:
            raise KitError("this install holds no demo event", status=404, code="not_found")
        loaded = await asyncio.to_thread(prof.read_profile_dir, demo, service.validator)
        return demo, str(loaded.document["name"])

    async def ask_demo(request: Request, problem: str = "", status: int = 200) -> Response:
        session = await need(request, "admin.profile.write")
        demo, name = await demo_profile()
        # As Load's: the confirm loads only the demo profile the question named.
        mark = await asyncio.to_thread(digest, demo)
        form = (
            f'<form method=post action="{BASE}/profile/demo" id="lanstage-replace" hidden>'
            f'<input type=hidden name="digest" value="{mark}"></form>'
        )
        body = await question(request, session, f"Start from the {name}?", demo, form, problem)
        return await ask_page(request, session, body, status)

    async def use_demo(request: Request) -> Response:
        session = await need(request, "admin.profile.write")
        demo, name = await demo_profile()
        asked = str((await request.form()).get("digest", ""))
        if asked and asked != await asyncio.to_thread(digest, demo):
            changed = notice(
                "warn", "The demo profile changed since you looked", "Check what it replaces now."
            )
            return await ask_demo(request, changed, 409)
        try:
            async with copies.around(session.user_id, name, await zone.read(request), demo):
                result = await service.import_dir(
                    demo,
                    PARTS,
                    session.user_id,
                    lambda z: zone.save(request, z),
                    guard(session),
                    what="demo",
                )
        except CopyFailed as exc:
            return await ask_demo(request, notice("down", COPY_FAILED, exc.message), exc.status)
        query = urlencode([("message", f"Started from the {result['name']}")])
        return RedirectResponse(f"{BASE}/profile?{query}", status_code=303)

    async def ask_staged(
        request: Request,
        session: Session,
        token: str,
        title: str,
        problem: str = "",
        status: int = 200,
    ) -> Response:
        """The question for a file kept under `token` (an upload's, or a copy's)."""
        form = (
            f'<form method=post action="{BASE}/profile/upload" id="lanstage-replace" hidden>'
            f'<input type=hidden name="staged" value="{esc(token)}"></form>'
        )
        body = await question(request, session, title, stage.root / token, form, problem)
        return await ask_page(request, session, body, status)

    async def ask_upload(request: Request) -> Response:
        session = await need(request, "admin.profile.write")
        return await ask_page(request, session, upload_card())

    async def refused_upload(
        request: Request, session: Session, exc: KitError, status: int
    ) -> Response:
        problem = notice("down", "Couldn't load that file", exc.message)
        return await ask_page(request, session, upload_card(problem), status)

    async def check_upload(request: Request) -> Response:
        session = await need(request, "admin.profile.write")
        try:
            raw = await capped_body(request, prof.MAX_ZIP_BYTES + FORM_SLACK)
            async with _replayed(request, raw).form() as form:
                data = await _file(form)
            token, _, loaded = await stage.put(data)
        except KitError as exc:
            if exc.status != 400:
                raise
            return await refused_upload(request, session, exc, 400)
        return await ask_staged(
            request, session, token, f"Upload the {loaded.document['name']} profile?"
        )

    async def upload(request: Request) -> Response:
        session = await need(request, "admin.profile.write")
        token = str((await request.form()).get("staged", ""))
        try:
            name = await stage.name(token)
            staged = stage.root / token
            async with copies.around(session.user_id, name, await zone.read(request), staged):
                result = await stage.load(
                    token, session.user_id, lambda z: zone.save(request, z), guard(session)
                )
        except CopyFailed as exc:
            failed = notice("down", COPY_FAILED, exc.message)
            title = f"Upload the {name} profile?"
            return await ask_staged(request, session, token, title, failed, exc.status)
        except StagedGone:
            gone = KitError("That file is no longer waiting. Choose it again.")
            return await refused_upload(request, session, gone, 409)
        except KitError as exc:
            if exc.status != 400:
                raise
            return await refused_upload(request, session, exc, 400)
        query = urlencode([("message", f"Loaded {result['name']}")])
        return RedirectResponse(f"{BASE}/profile?{query}", status_code=303)

    async def ask_copy(request: Request) -> Response:
        """A copy loads as an upload does: checked and kept aside, then the same question."""
        session = await need(request, "admin.profile.write")
        copy, file = await copies.get(request.path_params["copy"])
        token, _, _ = await stage.put(await asyncio.to_thread(file.read_bytes))
        title = f"Load the copy saved {_moment(copy.at, await zone.read(request))}?"
        return await ask_staged(request, session, token, title)

    async def download_copy(request: Request) -> Response:
        await need(request, "admin.profile.read")
        copy, file = await copies.get(request.path_params["copy"])
        return FileResponse(file, media_type="application/zip", filename=f"profile-{copy.id}.zip")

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
        name, _ = await service.folder_profile()
        try:
            async with copies.around(session.user_id, name, await zone.read(request)):
                result = await service.load_profile(
                    session.user_id, lambda z: zone.save(request, z), guard(session)
                )
        except CopyFailed as exc:
            failed = notice("down", COPY_FAILED, exc.message)
            return await ask_load(request, failed, exc.status)
        query = urlencode(
            [("message", f"Loaded {result['name']}")] + [("warn", w) for w in result["warnings"]]
        )
        return RedirectResponse(f"{BASE}/profile?{query}", status_code=303)

    return [
        Route("/profile", profile_page),
        Route("/profile/save", profile_save, methods=["POST"]),
        Route("/profile/load", ask_load, methods=["GET"]),
        Route("/profile/load", profile_load, methods=["POST"]),
        Route("/profile/demo", ask_demo, methods=["GET"]),
        Route("/profile/demo", use_demo, methods=["POST"]),
        Route("/profile/upload", ask_upload, methods=["GET"]),
        Route("/profile/upload", upload, methods=["POST"]),
        Route("/profile/upload/check", check_upload, methods=["POST"]),
        Route("/profile/copies/{copy}", ask_copy, methods=["POST"]),
        Route("/profile/copies/{copy}/download", download_copy, methods=["GET"]),
    ]
