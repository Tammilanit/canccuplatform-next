"""Settings and profile logic behind the API and the pages.

Settings and the profile are per tenant: every method that touches them runs for the current
tenant (set by the kit from the request's hostname), reads and writes only that tenant's rows and
event folder, and publishes on that tenant's stream.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import shutil
import tempfile
from collections.abc import Awaitable, Callable, Mapping
from contextvars import ContextVar
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator
from lanstage_kit import Bus, KitError, tenant_file

from . import profile as prof
from .db import Store
from .declarations import KEY_RE, Declaration, check_values
from .event_zone import KEY as ZONE_KEY
from .event_zone import MODULE as ZONE_MODULE
from .event_zone import with_zone, without_zone

SetZone = Callable[[str], Awaitable[None]]
"""Sets the event record's time zone as the person who loads a profile (event_zone.py)."""
SettingsGuard = Callable[[int, dict[str, Any]], Awaitable[dict[str, Any]]]
"""What of a profile's admin settings (at that settings version) the person who loads it may
store: the alert settings only with their right, audited (alert_api.guard_settings)."""

LOAD_CHANGED: ContextVar[bool] = ContextVar("lanstage_admin_load_changed", default=False)
"""Set once a load has begun to change the setup (#1528): a load that fails after that is no load
that changed nothing, so the copies saved before it must stay (profile_copies.py)."""

log = logging.getLogger("lanstage.admin")


class BadSettings(KitError):
    status = 400
    code = "settings_invalid"


class NoProfile(KitError):
    status = 409
    code = "no_profile"


def _summary(document: dict[str, Any], upgraded_from: int | None) -> dict[str, Any]:
    result: dict[str, Any] = {
        "name": document["name"],
        "schema_version": document["schema_version"],
    }
    if upgraded_from is not None:
        result["upgraded_from"] = upgraded_from
    return result


def _replace_dir(target: Path, staging: Path) -> None:
    target.mkdir(parents=True, exist_ok=True)
    for child in target.iterdir():
        shutil.rmtree(child) if child.is_dir() else child.unlink()
    for child in staging.iterdir():
        shutil.move(str(child), target / child.name)


def _copy_parts(source: Path, parts: tuple[str, ...], target: Path) -> None:
    for part in parts:
        src = source / part
        if src.is_dir():
            shutil.copytree(src, target / part)
        elif src.is_file():
            shutil.copy(src, target / part)


class Service:
    def __init__(
        self,
        store: Store,
        bus: Bus,
        validator: Draft202012Validator,
        files_root: Path,
        declarations: dict[str, Declaration],
        demo_dir: Path | None = None,
    ) -> None:
        self.store = store
        # The demo event's profile and assets, which "Start from the demo" loads (#1520); the
        # image carries them (Dockerfile), so the demo is that of the running commit.
        self.demo_dir = demo_dir
        self.bus = bus
        self.validator = validator
        self.files_root = files_root
        self.declarations = {m: d.settings for m, d in declarations.items()}
        self.groups = {m: d.groups for m, d in declarations.items()}

    @property
    def event_dir(self) -> Path:
        """The current tenant's event folder: `<files root>/<tenant>/admin/event`."""
        return Path(tenant_file("admin", "event", root=str(self.files_root)))

    # settings
    def _answer(self, module: str, version: int, values: dict[str, Any]) -> dict[str, Any]:
        """The contract's Settings shape; a module that declares nothing has no groups."""
        groups = [g.as_json() for g in self.groups.get(module, [])]
        return {"module": module, "settings_version": version, "values": values, "groups": groups}

    async def get_settings(self, module: str, *, zone: str | None = None) -> dict[str, Any]:
        """`zone` is the event record's time zone, which admin's answer carries (event_zone.py)."""
        version, values = await self.store.get_settings(module)
        return self._answer(module, version, with_zone(module, values, zone))

    def check_settings(self, module: str, values: dict[str, Any]) -> None:
        """Refuses what a save would refuse, before any part of it is applied."""
        for key, value in values.items():
            flat = value if isinstance(value, list) else [value]
            if not KEY_RE.match(key) or not all(
                isinstance(v, str | int | float | bool) for v in flat
            ):
                raise BadSettings(f"bad setting {key!r}")
        problem = check_values(self.declarations.get(module, []), values)
        if problem:
            raise BadSettings(problem)

    async def put_settings(
        self,
        module: str,
        expected_version: int,
        values: dict[str, Any],
        actor: str,
        *,
        zone: str | None = None,
    ) -> dict[str, Any]:
        """Admin's `timezone` is checked but never stored: the caller has put it in the event
        record already, and `zone` is that record's zone for the answer."""
        self.check_settings(module, values)
        return await self._save(module, expected_version, values, actor, zone)

    async def _save(
        self,
        module: str,
        expected_version: int,
        values: dict[str, Any],
        actor: str,
        zone: str | None = None,
    ) -> dict[str, Any]:
        values = without_zone(module, values)
        _, old = await self.store.get_settings(module)
        old = without_zone(module, old)
        version = await self.store.put_settings(module, expected_version, values)
        keys = sorted(k for k in old.keys() | values.keys() if old.get(k) != values.get(k))
        await self.bus.publish(
            "admin.settings.changed",
            {"module": module, "keys": keys, "settings_version": version, "actor_user_id": actor},
            version=1,
        )
        if keys:
            # The settings are already committed: the change log only feeds the Settings page,
            # so a failed write must not lose the event or answer 500 for a save that happened.
            try:
                await self.store.record_change(module, {k: values.get(k) for k in keys}, actor)
            except Exception:
                log.exception("could not record the settings change of %s", module)
        return self._answer(module, version, with_zone(module, values, zone))

    async def patch_settings(
        self, module: str, expected_version: int, values: dict[str, Any], actor: str
    ) -> dict[str, Any]:
        """A module sets some keys of its own settings and keeps the rest (contracts/admin.md,
        Settings); the store's version check still refuses a stale write. Only the keys it
        brings are checked: a stored value a later declaration refuses (an allowlist saved
        before its ids were checked, #1258) must not block the module's write of another key."""
        self.check_settings(module, values)
        _, old = await self.store.get_settings(module)
        return await self._save(module, expected_version, {**old, **values}, actor)

    # profile
    async def _document(self, zone: str | None, *, whole: bool = False) -> dict[str, Any]:
        """The loaded record with the stored settings of its modules; `whole` (a copy that undoes
        a load) names every module a profile can set instead, `{}` for one at its defaults: a load
        writes only the modules its profile names, so only then does loading the copy back put
        each part a later load set back where it was. A module outside the schema's list can't be
        named in a profile, and no load ever changes it."""
        record = await self.store.get_profile()
        if record is None:
            raise NoProfile("no profile has been loaded yet")
        document = dict(record)
        settings: dict[str, Any] = {}
        modules = dict.fromkeys(record["modules"])
        schema = self.validator.schema
        if whole and isinstance(schema, Mapping):
            modules |= dict.fromkeys(schema["$defs"]["module"]["enum"])
        for module in modules:
            _, values = await self.store.get_settings(module)
            values = with_zone(module, values, zone)
            if values or whole:
                settings[module] = values
        if settings:
            document["settings"] = settings
        return document

    async def _publish_profile(self, type: str, document: dict[str, Any], actor: str) -> None:
        await self.bus.publish(
            type,
            {
                "profile_name": document["name"],
                "schema_version": document["schema_version"],
                "actor_user_id": actor,
            },
            version=1,
        )

    async def _note(self, what: str, document: dict[str, Any], actor: str) -> None:
        """A line of the profile's history (#1520). The save or load is already done: the history
        only feeds the Event profile page, so a failed write is logged, never the answer."""
        try:
            await self.store.record_profile(what, str(document["name"]), actor)
        except Exception:
            log.exception("could not record the profile's history")

    async def save_profile(self, actor: str, zone: str | None = None) -> dict[str, Any]:
        """Write the current profile into the event folder, with the event record's `zone`."""
        document = await self._document(zone)
        await asyncio.to_thread(prof.write_profile_dir, self.event_dir, document, None)
        await self._note("saved", document, actor)
        await self._publish_profile("admin.profile.saved", document, actor)
        return _summary(document, None)

    async def load_profile(
        self, actor: str, set_zone: SetZone | None = None, guard: SettingsGuard | None = None
    ) -> dict[str, Any]:
        """Read the profile from the event folder and apply it."""
        loaded = await asyncio.to_thread(prof.read_profile_dir, self.event_dir, self.validator)
        await self._apply(loaded.document, actor, set_zone, guard)
        await self._note("loaded", loaded.document, actor)
        await self._publish_profile("admin.profile.loaded", loaded.document, actor)
        return {**_summary(loaded.document, loaded.upgraded_from), "warnings": loaded.warnings}

    async def _apply(
        self,
        document: dict[str, Any],
        actor: str,
        set_zone: SetZone | None,
        guard: SettingsGuard | None = None,
    ) -> None:
        """The profile's `admin.timezone` goes to the event record through `set_zone`, first, so
        a refusal changes nothing; without one (the dev seed, which no person runs) it is left
        to the event record as it is. Admin's settings pass `guard`, the same way."""
        for module, values in document.get("settings", {}).items():
            problem = check_values(self.declarations.get(module, []), values)
            if problem:
                raise prof.ProfileInvalid(f"settings/{module}: {problem}")
        zone = document.get("settings", {}).get(ZONE_MODULE, {}).get(ZONE_KEY)
        if set_zone is not None and isinstance(zone, str):
            await set_zone(zone)
        LOAD_CHANGED.set(True)
        for module, values in document.get("settings", {}).items():
            version, _ = await self.store.get_settings(module)
            if module == ZONE_MODULE and guard is not None:
                values = await guard(version, values)
            await self.put_settings(module, version, values, actor)
        # Last: "Loaded … by" must not claim a load that a failed settings write cut short.
        record = {k: v for k, v in document.items() if k != "settings"}
        await self.store.set_profile(record, loaded_by=actor)

    async def export_zip(self, actor: str, zone: str | None = None) -> bytes:
        """The current profile as a zip, built aside: the event folder keeps the profile that
        "Load again" loads, so downloading first never changes what a load replaces it with."""
        document, data = await self._zip(zone)
        await self._publish_profile("admin.profile.saved", document, actor)
        return data

    async def profile_zip(self, zone: str | None) -> bytes:
        """The copy a load saves first (profile_copies.py): the export's zip, but whole (see
        `_document`), and without its event, as it is no save of the person's."""
        return (await self._zip(zone, whole=True))[1]

    async def _zip(self, zone: str | None, *, whole: bool = False) -> tuple[dict[str, Any], bytes]:
        document = await self._document(zone, whole=whole)
        if whole:
            # A folder load only warns about a missing file; a copy that named it could never be
            # loaded back through an upload's checks (#1538).
            document = prof.without_missing(document, self.event_dir)
        with tempfile.TemporaryDirectory() as tmp:
            staging = Path(tmp)
            await asyncio.to_thread(prof.write_profile_dir, staging, document, self.event_dir)
            return document, await asyncio.to_thread(prof.pack_zip, staging)

    async def folder_profile(self) -> tuple[str | None, KitError | None]:
        """The name of the profile in the event folder, which Load loads, or why it can't be
        loaded; (None, None) only when the folder holds no profile.yaml at all."""
        if not (self.event_dir / "profile.yaml").is_file():
            return None, None
        try:
            loaded = await asyncio.to_thread(prof.read_profile_dir, self.event_dir, self.validator)
        except KitError as exc:
            return None, exc
        return str(loaded.document["name"]), None

    async def import_zip(
        self,
        data: bytes,
        actor: str,
        set_zone: SetZone | None = None,
        guard: SettingsGuard | None = None,
    ) -> dict[str, Any]:
        """Apply a profile zip; every file it names must be in it (contracts/profile.md)."""
        with tempfile.TemporaryDirectory() as tmp:
            staging = Path(tmp)
            await asyncio.to_thread(prof.unpack_zip, data, staging)
            return await self.import_staged(staging, actor, set_zone, guard)

    async def import_dir(
        self,
        source: Path,
        parts: tuple[str, ...],
        actor: str,
        set_zone: SetZone | None = None,
        guard: SettingsGuard | None = None,
        *,
        what: str = "loaded",
    ) -> dict[str, Any]:
        """Apply the profile in `source` as an import does: only `parts` of it (the profile and
        its assets) replace the event folder, so `source` itself is never moved or changed."""
        with tempfile.TemporaryDirectory() as tmp:
            staging = Path(tmp)
            await asyncio.to_thread(_copy_parts, source, parts, staging)
            return await self.import_staged(staging, actor, set_zone, guard, what=what)

    async def import_staged(
        self,
        staging: Path,
        actor: str,
        set_zone: SetZone | None,
        guard: SettingsGuard | None = None,
        *,
        what: str = "loaded",
    ) -> dict[str, Any]:
        """`what` is the line the history gets: "loaded", or "demo" for the demo event's."""
        loaded = await asyncio.to_thread(prof.read_profile_dir, staging, self.validator)
        if loaded.warnings:
            raise prof.ProfileInvalid(loaded.warnings[0])
        await self._apply(loaded.document, actor, set_zone, guard)
        await asyncio.to_thread(_replace_dir, self.event_dir, staging)
        await self._note(what, loaded.document, actor)
        # Only now: theming re-reads the logo on this event, so the new files must be in place.
        await self._publish_profile("admin.profile.loaded", loaded.document, actor)
        return _summary(loaded.document, loaded.upgraded_from)

    # the profile's design, for theming at revision 0
    async def profile_theme(self) -> dict[str, Any]:
        record = await self.store.get_profile() or {}
        logo = await self.profile_logo()
        return {
            "theme": record.get("theme", {}),
            "logo_main": None
            if logo is None
            else {"sha256": hashlib.sha256(logo).hexdigest(), "bytes": len(logo)},
        }

    async def profile_logo(self) -> bytes | None:
        """The file `logos.main` names, from the current tenant's event folder; None without one."""
        record = await self.store.get_profile() or {}
        path = (record.get("logos") or {}).get("main")
        if not isinstance(path, str):
            return None
        event = self.event_dir.resolve()
        file = (event / path).resolve()
        # The schema already refuses `..` and absolute paths; this keeps a stored record honest too.
        if not file.is_relative_to(event) or not file.is_file():
            return None
        return await asyncio.to_thread(file.read_bytes)
