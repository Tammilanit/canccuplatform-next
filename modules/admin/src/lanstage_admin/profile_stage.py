"""A profile looked at before it is loaded (#748; the admin control room brief, sheet 09 C, U8):
what a load of the event folder's profile, or of an uploaded file, would replace.

An uploaded file waits, checked and unpacked, in the tenant's files (`admin/staged/<token>`) for
the person's confirm, so its question can name what it replaces and the confirm loads exactly
the file that was named. The files volume is the only place it lives, so any container can take
the confirm; one not confirmed is swept at a later check, after an hour or once the event has KEEP
newer ones."""

from __future__ import annotations

import asyncio
import hashlib
import os
import re
import secrets
import shutil
import time
from pathlib import Path
from typing import Any

from lanstage_kit import KitError, tenant_file
from starlette.datastructures import FormData, UploadFile
from starlette.requests import Request
from starlette.types import Message

from . import profile as prof
from .declarations import check_values
from .profile_changes import Setup, replaces
from .service import Service, SettingsGuard, SetZone

STAGED = "staged"
MAX_AGE_S = 3600
# Waiting copies (up to 50 MB each) sit outside the event's storage quota, which keeps one event
# from filling the volume the others share (contracts/tenants.md), so a check keeps only the
# newest few.
KEEP = 3
# What an upload form carries beside its file (boundaries, part headers): far under this.
FORM_SLACK = 64 * 1024
TOKEN = re.compile(r"^[A-Za-z0-9_-]{32,64}$")
# A claimed upload is renamed aside first, so two confirms of one file never both load it.
CLAIMED = ".loading"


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


def replayed(request: Request, body: bytes) -> Request:
    """The request again, with its body already read, so its form can be parsed from it."""

    async def receive() -> Message:
        return {"type": "http.request", "body": body, "more_body": False}

    return Request(request.scope, receive)


async def form_file(form: FormData) -> bytes:
    file = form.get("profile")
    if not isinstance(file, UploadFile):
        raise KitError("choose a profile file", status=400, code="profile_invalid")
    # The body's cap leaves room for the form's own parts; the file has its own.
    if file.size is not None and file.size > prof.MAX_ZIP_BYTES:
        raise prof.ProfileInvalid("profile zip is too large")
    return await file.read()


class StagedGone(KitError):
    status = 409
    code = "staged_gone"


def digest(directory: Path) -> str:
    """The folder profile's fingerprint, which the question carries to its confirm."""
    return hashlib.sha256((directory / "profile.yaml").read_bytes()).hexdigest()


def assets(directory: Path, named: Any) -> dict[str, str | None]:
    """Each role or name of a profile's `logos` or `sounds` (`named`) by its file's SHA-256 in
    `directory`; None for a file that is missing or would leave it."""
    if not isinstance(named, dict):
        return {}
    root = directory.resolve()
    found: dict[str, str | None] = {}
    for key, path in named.items():
        file = (root / str(path)).resolve()
        # The schema already refuses `..` and absolute paths; this keeps a stored record honest too.
        ok = file.is_relative_to(root) and file.is_file()
        found[key] = hashlib.sha256(file.read_bytes()).hexdigest() if ok else None
    return found


async def what_it_replaces(
    service: Service,
    directory: Path,
    document: dict[str, Any],
    zone: str,
    may_alerts: bool,
    published: bool = False,
) -> list[tuple[str, str]]:
    """(part, what of it changes) were the profile in `directory` loaded now; `published`:
    theming has a published revision, whose look wins over the profile's."""
    settings = {m: (await service.store.get_settings(m))[1] for m in document.get("settings", {})}
    record = await service.store.get_profile()
    old = record or {}
    event = service.event_dir
    now = Setup(
        record,
        settings,
        zone,
        await asyncio.to_thread(assets, event, old.get("logos")),
        await asyncio.to_thread(assets, event, old.get("sounds")),
    )
    return replaces(
        document,
        now,
        service.declarations,
        new_logos=await asyncio.to_thread(assets, directory, document.get("logos")),
        new_sounds=await asyncio.to_thread(assets, directory, document.get("sounds")),
        may_alerts=may_alerts,
        published=published,
    )


class Stage:
    def __init__(self, service: Service) -> None:
        self.service = service

    @property
    def root(self) -> Path:
        return Path(tenant_file("admin", STAGED, root=str(self.service.files_root)))

    def _sweep(self) -> None:
        """Drop copies older than an hour, and all waiting ones but the newest KEEP - 1, so the
        check about to stage holds the event to KEEP. One being loaded stays until its load ends."""
        if not self.root.is_dir():
            return
        old = time.time() - MAX_AGE_S
        waiting: list[tuple[float, Path]] = []
        for child in self.root.iterdir():
            try:
                mtime = child.stat().st_mtime
            except FileNotFoundError:
                continue
            if mtime < old:
                shutil.rmtree(child, ignore_errors=True)
            elif not child.name.endswith(CLAIMED):
                waiting.append((mtime, child))
        waiting.sort(reverse=True)
        for _, child in waiting[KEEP - 1 :]:
            shutil.rmtree(child, ignore_errors=True)

    def _unpack(self, data: bytes, target: Path) -> prof.LoadedProfile:
        prof.unpack_zip(data, target)
        loaded = prof.read_profile_dir(target, self.service.validator)
        # Everything the load itself would refuse is refused here, before the question.
        if loaded.warnings:
            raise prof.ProfileInvalid(loaded.warnings[0])
        for module, values in loaded.document.get("settings", {}).items():
            problem = check_values(self.service.declarations.get(module, []), values)
            if problem:
                raise prof.ProfileInvalid(f"settings/{module}: {problem}")
        return loaded

    async def put(self, data: bytes) -> tuple[str, Path, prof.LoadedProfile]:
        """Check and keep an uploaded zip; (its token, its folder, the profile)."""
        await asyncio.to_thread(self._sweep)
        token = secrets.token_urlsafe(32)
        target = self.root / token
        try:
            loaded = await asyncio.to_thread(self._unpack, data, target)
        except BaseException:
            await asyncio.to_thread(shutil.rmtree, target, True)
            raise
        return token, target, loaded

    async def name(self, token: str) -> str:
        """The name of the profile kept under `token`; StagedGone when no file waits under it."""
        if not TOKEN.match(token) or not (self.root / token).is_dir():
            raise StagedGone("that file is no longer waiting")
        try:
            loaded = await asyncio.to_thread(
                prof.read_profile_dir, self.root / token, self.service.validator
            )
        except (OSError, KitError) as exc:
            raise StagedGone("that file is no longer waiting") from exc
        return str(loaded.document["name"])

    async def load(
        self, token: str, actor: str, set_zone: SetZone, guard: SettingsGuard
    ) -> dict[str, Any]:
        """Load the file kept under `token`, once; StagedGone when no file waits under it."""
        if not TOKEN.match(token):
            raise StagedGone("that file is no longer waiting")
        claimed = self.root / f"{token}{CLAIMED}"
        try:
            await asyncio.to_thread(os.rename, self.root / token, claimed)
        except OSError as exc:
            raise StagedGone("that file is no longer waiting") from exc
        try:
            # A file past the sweep's age may be swept by a parallel check before the utime
            # below freshens it, mid-load: it is no longer waiting (#1538).
            try:
                checked = (await asyncio.to_thread(os.stat, claimed)).st_mtime
            except OSError:
                checked = 0.0
            if checked < time.time() - MAX_AGE_S:
                raise StagedGone("that file is no longer waiting")
            # Fresh again, so a check's sweep never takes a file while it loads.
            await asyncio.to_thread(os.utime, claimed)
            return await self.service.import_staged(claimed, actor, set_zone, guard)
        finally:
            await asyncio.to_thread(shutil.rmtree, claimed, True)
