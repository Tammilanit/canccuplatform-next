"""Copies of the setup saved before a load (#748; the admin control room brief, sheet 09 C, U8 A):
every load and upload from the Event profile page first saves today's setup as a profile, so a
wrong load is undone by loading the copy back. An upload or a start from the demo also replaces
the event folder, so when the folder holds a save that differs from today's setup, that save is
kept as a copy too (#1528).

A copy is a profile zip in the tenant's files, `admin/copies/<id>.zip`: today's setup as the
export makes it (`Service.profile_zip`), or the folder's save as it was. Beside it, `<id>.json`:
when, by whom, before loading what, and of what. Like the checked uploads, copies sit outside the
event's storage quota, so an event keeps only its KEEP newest."""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import logging
import os
import re
import secrets
import tempfile
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from jsonschema import Draft202012Validator
from lanstage_kit import KitError, tenant_file

from . import profile as prof
from .profile_stage import what_it_replaces
from .service import LOAD_CHANGED, Service

KEEP = 3
FOLDER = "copies"
# The id sorts as the time it was saved, and can't leave the folder.
ID = re.compile(r"^\d{8}T\d{12}-[0-9a-f]{8}$")
# A zip without its note is a save that died between the two; one this old is no save running.
STRAY_S = 3600
# What a copy is of: today's setup, or the save in the event folder that a load replaced.
OF_SETUP = "setup"
OF_FOLDER = "folder"

log = logging.getLogger("lanstage.admin")

# The copies of loads still running in this container. Another load of the same event that ends
# first prunes, and must leave these: they are the running load's way back (#1538). Loads in two
# containers at once are not covered; they already race on the event folder itself.
_RUNNING: set[str] = set()


class CopyFailed(KitError):
    status = 503
    code = "copy_failed"


@dataclass(frozen=True)
class Copy:
    id: str
    at: datetime
    by: str | None  # the user id of whoever loaded; None once that person was deleted
    before: str  # the name of the profile whose load it was saved before
    of: str = OF_SETUP


def _pack_folder(event: Path, validator: Draft202012Validator) -> bytes:
    """The folder's save as a zip, without the logos and sounds whose files the folder lacks: its
    load only warns about a missing file, but a copy that named one could never be loaded back
    through an upload's checks, as with the setup's copy (`Service.profile_zip`; #1545)."""
    document = prof.without_missing(prof.read_profile_dir(event, validator).document, event)
    with tempfile.TemporaryDirectory() as tmp:
        staging = Path(tmp)
        prof.write_profile_dir(staging, document, event)
        return prof.pack_zip(staging)


def _fingerprints(root: Path) -> dict[str, str]:
    """A profile folder's files as a load takes them (profile.yaml and assets/), by SHA-256."""
    files = [root / "profile.yaml", *sorted((root / "assets").rglob("*"))]
    found: dict[str, str] = {}
    for file in files:
        if file.is_file():
            with file.open("rb") as f:
                digest = hashlib.file_digest(f, "sha256").hexdigest()
            found[file.relative_to(root).as_posix()] = digest
    return found


class Copies:
    def __init__(self, service: Service) -> None:
        self.service = service

    @property
    def root(self) -> Path:
        return Path(tenant_file("admin", FOLDER, root=str(self.service.files_root)))

    @contextlib.asynccontextmanager
    async def around(
        self, actor: str, before: str | None, zone: str, replacing: Path | None = None
    ) -> AsyncIterator[list[Copy]]:
        """Save today's setup, then run the load of `before` inside; `replacing` is the folder
        that load puts in place of the event folder (an upload's, the demo's), whose save is then
        kept too when it would be lost. Older copies make room only once the load succeeded. A
        load that fails before it changes anything (a refused file or time zone) drops its own
        copies instead; one that fails later (a settings write, the folder's replacing, the event
        after it) keeps them, as they are then the only way back. `before` None (a folder that
        holds no loadable profile, whose load fails at once) saves no copy."""
        saved: list[Copy] = []
        changed = LOAD_CHANGED.set(False)
        try:
            if before is not None:
                # The folder's first, so today's setup, the usual way back, tops the list.
                if replacing is not None and await self.folder_at_risk(zone, replacing):
                    saved.append(await self._keep(actor, before, OF_FOLDER, self._folder_zip))
                copy = await self.save(actor, before, zone)
                saved += [copy] if copy else []
            _RUNNING.update(c.id for c in saved)
            yield saved
        except BaseException:
            if not LOAD_CHANGED.get():
                for copy in saved:
                    await asyncio.to_thread(self._drop, copy)
            raise
        finally:
            _RUNNING.difference_update(c.id for c in saved)
            LOAD_CHANGED.reset(changed)
        await asyncio.to_thread(self._prune, {c.id for c in saved})

    async def folder_at_risk(self, zone: str, replacing: Path) -> bool:
        """Whether putting `replacing` in place of the event folder loses a save there: the
        folder holds a profile that `replacing` does not hold as it is, and loading it back would
        change today's setup. A profile.yaml that can't be read is no save of the page's (a save
        always reads back), and its load could not be undone through a copy either."""
        event = self.service.event_dir
        if not (event / "profile.yaml").is_file():
            return False
        if await asyncio.to_thread(_fingerprints, event) == await asyncio.to_thread(
            _fingerprints, replacing
        ):
            return False
        try:
            loaded = await asyncio.to_thread(prof.read_profile_dir, event, self.service.validator)
        except KitError:
            return False
        record = await self.service.store.get_profile()
        document = loaded.document
        if record is None or {k: v for k, v in document.items() if k != "settings"} != record:
            return True
        return bool(await what_it_replaces(self.service, event, document, zone, True))

    async def _folder_zip(self) -> bytes:
        return await asyncio.to_thread(_pack_folder, self.service.event_dir, self.service.validator)

    async def save(self, actor: str, before: str, zone: str) -> Copy | None:
        """Save today's setup before a load of `before`; None when nothing was ever loaded, as
        there is then no setup to save as a profile. CopyFailed when it can't be saved, and then
        the load must not start. Nothing is pruned here (`around`)."""
        if await self.service.store.get_profile() is None:
            return None
        return await self._keep(actor, before, OF_SETUP, lambda: self.service.profile_zip(zone))

    async def _keep(
        self, actor: str, before: str, of: str, data: Callable[[], Awaitable[bytes]]
    ) -> Copy:
        """Write the copy `data` makes; CopyFailed when it can't be written."""
        at = datetime.now(UTC)
        copy = Copy(f"{at:%Y%m%dT%H%M%S%f}-{secrets.token_hex(4)}", at, actor, before, of)
        try:
            await asyncio.to_thread(self._write, copy, await data())
        except (OSError, KitError) as exc:
            log.warning("profile copy not saved: %s", exc)
            why = exc.message if isinstance(exc, KitError) else "the event's files can't be written"
            what = "today's setup" if of == OF_SETUP else "the save in the event folder"
            raise CopyFailed(f"Nothing was loaded: {what} couldn't be saved ({why}).") from exc
        return copy

    def _write(self, copy: Copy, data: bytes) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        part = self.root / f".{copy.id}.part"
        zip_path = self.root / f"{copy.id}.zip"
        note = {"at": copy.at.isoformat(), "by": copy.by, "before": copy.before, "of": copy.of}
        try:
            part.write_bytes(data)
            os.replace(part, zip_path)
            # The note last: a copy is listed only once its whole zip is in place.
            part.write_text(json.dumps(note))
            os.replace(part, self.root / f"{copy.id}.json")
        except BaseException:
            part.unlink(missing_ok=True)
            zip_path.unlink(missing_ok=True)
            raise

    def _list(self) -> list[Copy]:
        if not self.root.is_dir():
            return []
        found = []
        for note in self.root.glob("*.json"):
            if not ID.match(note.stem) or not note.with_suffix(".zip").is_file():
                continue
            try:
                data = json.loads(note.read_text())
                at = datetime.fromisoformat(data["at"])
                by = None if data.get("by") is None else str(data["by"])
                of = str(data.get("of", OF_SETUP))
                found.append(Copy(note.stem, at, by, str(data["before"]), of))
            except (OSError, ValueError, KeyError, TypeError):
                continue
        return sorted(found, key=lambda c: c.id, reverse=True)

    def _drop(self, copy: Copy) -> None:
        """A failure here leaves one copy too many, which the next prune takes."""
        with contextlib.suppress(OSError):
            # The note first: without it the copy is no longer listed.
            (self.root / f"{copy.id}.json").unlink(missing_ok=True)
            (self.root / f"{copy.id}.zip").unlink(missing_ok=True)

    def _prune(self, own: set[str]) -> None:
        """Keep the KEEP newest, always with this load's `own` among them, whatever the clocks
        say of the rest, and the copies of loads still running; a failure here leaves one copy
        too many, never a load undone."""
        listed = self._list()
        others = [c.id for c in listed if c.id not in own]
        kept = own | _RUNNING | set(others[: max(KEEP - len(own), 0)])
        dropped = {c.id for c in listed} - kept
        stray = time.time() - STRAY_S
        with contextlib.suppress(OSError):
            for file in self.root.iterdir():
                # "<id>.zip", "<id>.json"; a save's ".<id>.part" has no id here, so only its age.
                stem = file.name.split(".")[0]
                if stem in kept:
                    continue
                if stem in dropped or file.stat().st_mtime < stray:
                    file.unlink(missing_ok=True)

    async def list(self) -> list[Copy]:
        """The copies, newest first."""
        return await asyncio.to_thread(self._list)

    async def get(self, copy_id: str) -> tuple[Copy, Path]:
        """The copy and its zip; 404 when there is no such copy."""
        if ID.match(copy_id):
            for copy in await self.list():
                if copy.id == copy_id:
                    return copy, self.root / f"{copy.id}.zip"
        raise KitError("no such copy", status=404, code="not_found")


def forget_person(folder: Path, person: str) -> None:
    """A deleted person (#1529) leaves the copies' notes: each keeps when and before what."""
    if not folder.is_dir():
        return
    for note in folder.glob("*.json"):
        try:
            data = json.loads(note.read_text())
        except (OSError, ValueError):
            continue
        if not isinstance(data, dict) or data.get("by") != person:
            continue
        del data["by"]
        # Written aside and moved over, as _write does: a note is never half there.
        part = folder / f".{note.stem}.part"
        part.write_text(json.dumps(data))
        os.replace(part, note)
