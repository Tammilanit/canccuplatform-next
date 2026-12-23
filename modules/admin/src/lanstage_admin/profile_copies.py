"""Copies of the setup saved before a load (#748; the admin control room brief, sheet 09 C, U8 A):
every load and upload from the Event profile page first saves today's setup as a profile, so a
wrong load is undone by loading the copy back.

A copy is the export's zip (`Service.profile_zip`) in the tenant's files, `admin/copies/<id>.zip`,
beside `<id>.json`: when, by whom, and before loading what. Like the checked uploads, copies sit
outside the event's storage quota, so an event keeps only its KEEP newest."""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
import re
import secrets
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from lanstage_kit import KitError, tenant_file

from .service import Service

KEEP = 3
FOLDER = "copies"
# The id sorts as the time it was saved, and can't leave the folder.
ID = re.compile(r"^\d{8}T\d{12}-[0-9a-f]{8}$")
# A zip without its note is a save that died between the two; one this old is no save running.
STRAY_S = 3600

log = logging.getLogger("lanstage.admin")


class CopyFailed(KitError):
    status = 503
    code = "copy_failed"


@dataclass(frozen=True)
class Copy:
    id: str
    at: datetime
    by: str | None  # the user id of whoever loaded; None once that person was deleted
    before: str  # the name of the profile whose load it was saved before


class Copies:
    def __init__(self, service: Service) -> None:
        self.service = service

    @property
    def root(self) -> Path:
        return Path(tenant_file("admin", FOLDER, root=str(self.service.files_root)))

    @contextlib.asynccontextmanager
    async def around(self, actor: str, before: str | None, zone: str) -> AsyncIterator[Copy | None]:
        """Save today's setup, then run the load of `before` inside. Older copies make room only
        once the load succeeded: a load that fails changed nothing, so its copy goes instead.
        `before` None (a folder that holds no loadable profile, whose load fails at once) saves
        no copy."""
        copy = None if before is None else await self.save(actor, before, zone)
        try:
            yield copy
        except BaseException:
            if copy is not None:
                await asyncio.to_thread(self._drop, copy)
            raise
        await asyncio.to_thread(self._prune)

    async def save(self, actor: str, before: str, zone: str) -> Copy | None:
        """Save today's setup before a load of `before`; None when nothing was ever loaded, as
        there is then no setup to save as a profile. CopyFailed when it can't be saved, and then
        the load must not start. Nothing is pruned here (`around`)."""
        if await self.service.store.get_profile() is None:
            return None
        at = datetime.now(UTC)
        copy = Copy(f"{at:%Y%m%dT%H%M%S%f}-{secrets.token_hex(4)}", at, actor, before)
        try:
            data = await self.service.profile_zip(zone)
            await asyncio.to_thread(self._write, copy, data)
        except (OSError, KitError) as exc:
            log.warning("profile copy not saved: %s", exc)
            why = exc.message if isinstance(exc, KitError) else "the event's files can't be written"
            raise CopyFailed(
                f"Nothing was loaded: today's setup couldn't be saved ({why})."
            ) from exc
        return copy

    def _write(self, copy: Copy, data: bytes) -> None:
        self.root.mkdir(parents=True, exist_ok=True)
        part = self.root / f".{copy.id}.part"
        zip_path = self.root / f"{copy.id}.zip"
        note = {"at": copy.at.isoformat(), "by": copy.by, "before": copy.before}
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
                found.append(Copy(note.stem, at, by, str(data["before"])))
            except (OSError, ValueError, KeyError, TypeError):
                continue
        return sorted(found, key=lambda c: c.id, reverse=True)

    def _drop(self, copy: Copy) -> None:
        """A failure here leaves one copy too many, which the next prune takes."""
        with contextlib.suppress(OSError):
            # The note first: without it the copy is no longer listed.
            (self.root / f"{copy.id}.json").unlink(missing_ok=True)
            (self.root / f"{copy.id}.zip").unlink(missing_ok=True)

    def _prune(self) -> None:
        """Keep the KEEP newest; a failure here leaves one copy too many, never a load undone."""
        listed = self._list()
        kept = {c.id for c in listed[:KEEP]}
        dropped = {c.id for c in listed[KEEP:]}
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
