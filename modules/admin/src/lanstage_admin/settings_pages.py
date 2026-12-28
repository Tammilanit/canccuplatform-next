"""The Settings pages: the list of parts (`/admin/settings`) and each part's form, whose save
writes the part's settings and, for admin's own, the event record's time zone (#891)."""

from __future__ import annotations

from datetime import UTC, datetime

from lanstage_kit import KitError, MissingRight, NotSignedIn
from lanstage_kit.rights import Session
from lanstage_kit.settings_rights import ORGANISER_READ, may_read_settings, may_write_settings
from lanstage_kit.ui import esc
from starlette.requests import Request
from starlette.responses import RedirectResponse, Response
from starlette.routing import Route

from .access_pages import access_row
from .alert_settings import GROUP as ALERTS_GROUP
from .auth import Auth
from .declarations import Group, Setting
from .event_zone import KEY as ZONE_KEY
from .event_zone import MODULE as ZONE_MODULE
from .event_zone import EventZone, with_zone
from .forms import from_form, typed
from .pages import BASE, MODULE_ICONS, SETTINGS_TABS, event_of, page, part_name
from .pictures import UNREAD, UPLOAD_RIGHT, PictureChoice, ScreenPictures, picture_settings
from .service import BadSettings, Service
from .settings_access import ReadSession, settings_session
from .settings_form import failure, has_previews, kept_after_conflict
from .settings_form import settings_form as settings_form_html
from .settings_view import SHOWN_CHANGES, glance, last_changes, settings_list, when

MODULES = (
    "screen",
    "tournament",
    "pizza",
    "bot",
    "admin",
    "games",
    "moments",
    "voices",
    "cast",
    "agenda",
    "notify",
    "theming",
)


def module_of(request: Request) -> str:
    module = str(request.path_params["module"])
    if module not in MODULES:
        raise KitError(f"unknown module {module}", status=404, code="not_found")
    return module


def read_only_note(module: str) -> str:
    """What a reader without the write right is told under the form (#746)."""
    who = "organisers" if module == "admin" else f"organisers and the {part_name(module)} lead"
    return f"You can see these settings; only {who} can change them."


def settings_routes(
    service: Service, auth: Auth, read: ReadSession, zone: EventZone, pictures: ScreenPictures
) -> list[Route]:
    async def shown(request: Request, module: str) -> tuple[int, dict[str, object]]:
        """A part's version and its values as saved; admin's with the event record's zone."""
        version, stored = await service.store.get_settings(module)
        event_zone = await zone.read(request) if module == ZONE_MODULE else None
        return version, with_zone(module, stored, event_zone)

    async def settings_index(request: Request) -> Response:
        session = await read(request.headers.get("cookie"))
        # Only the parts whose settings the person may see (#746): organisers see every part and
        # the event's access; a module's lead or crew sees that module's alone.
        organiser = session.has(ORGANISER_READ)
        shown_parts = [m for m in service.declarations if may_read_settings(session.rights, m)]
        if not shown_parts and not organiser:
            raise MissingRight(f"needs right {ORGANISER_READ}")
        event = await event_of(request)
        tz, now = (event.time_zone if event else "UTC"), datetime.now(UTC)
        changed = await service.store.last_changed()
        # A loaded profile can set a module that declares nothing (pizza): only organisers see it.
        recent = [
            c
            for c in await service.store.recent_changes(SHOWN_CHANGES * 10)
            if organiser or c.module in shown_parts
        ][:SHOWN_CHANGES]
        parts = [*service.declarations, *(c.module for c in recent)]
        groups = {m: part_name(m, settings=True) for m in parts}
        rows = [access_row(request.state.tenant)] if organiser else []
        for m in shown_parts:
            declared = service.declarations[m]
            _, values = await shown(request, m)
            about, values_now = glance(m, declared, values)
            rows.append(
                (
                    SETTINGS_TABS.get(m, f"{BASE}/settings/{m}"),
                    MODULE_ICONS.get(m, "sliders"),
                    groups[m],
                    about,
                    values_now,
                    when(changed.get(m), now, tz),
                )
            )
        # Signed-in names; a session from elsewhere (the CI stub) names at least itself.
        names = {u.id: u.name for u, _ in await auth.users()} if recent else {}
        names.setdefault(session.user_id, session.user_name)
        side = last_changes(recent, names, groups, service.declarations, now, tz)
        name = event.name if event and event.name else "the event"
        return await page(
            request,
            "Settings",
            f'<div class="lanstage-split">{settings_list(rows)}{side}</div>',
            session=session,
            current="settings",
            description_html=(
                f"How each part of {esc(name)} behaves. A change applies when you save it."
            ),
        )

    async def form_page(
        request: Request,
        module: str,
        session: Session,
        body: str,
        status: int = 200,
    ) -> Response:
        return await page(
            request,
            part_name(module, settings=True),
            body,
            status,
            session=session,
            current="settings",
            narrow=not has_previews(service.groups.get(module, [])),
            crumb=(f"{BASE}/settings", "Settings"),
            description_html=esc(
                f"How {part_name(module, settings=True)} behaves at this event. Each field says"
                " what it does; a change applies when you save it."
            ),
        )

    def form_of(module: str) -> tuple[list[Setting], list[Group]]:
        """The module's fields and cards, but admin's alert settings, whose own form is on
        Health (alert_pages.py, right `admin.alerts.write`)."""
        declared, groups = service.declarations.get(module, []), service.groups.get(module, [])
        if module != "admin":
            return declared, groups
        groups = [g for g in groups if g.id != ALERTS_GROUP]
        keys = {k for g in groups for k in g.keys}
        return [d for d in declared if d.key in keys], groups

    async def picture_choice(
        request: Request, module: str, session: Session, values: dict[str, object]
    ) -> PictureChoice:
        """What the form's picture fields offer (#1707): read only for someone who may write the
        settings, for the event of the request."""
        declared = picture_settings(service.declarations.get(module, []))
        if not declared or not may_write_settings(session.rights, module):
            return UNREAD
        chosen = [str(values.get(s.key) or "") for s in declared]
        href = f"{BASE}/settings/{module}/pictures"
        tenant = request.state.tenant["tenant_id"]
        return await pictures.choice(tenant, chosen, href, session.has(UPLOAD_RIGHT))

    async def picture(request: Request) -> Response:
        """A picture of the event for the form's field and picker, for whoever may write the
        settings: its file comes through admin, as the person may not read Screen's content."""
        module = module_of(request)
        if not picture_settings(service.declarations.get(module, [])):
            raise KitError("no picture setting here", status=404, code="not_found")
        await settings_session(read, request, module, write=True, declared=service.declarations)
        tenant = request.state.tenant["tenant_id"]
        found = await pictures.file(tenant, str(request.path_params["asset_id"]))
        if found is None:
            raise KitError("no such picture", status=404, code="not_found")
        kind = found.headers.get("content-type", "")
        if not kind.startswith("image/"):
            raise KitError("no such picture", status=404, code="not_found")
        headers = {"cache-control": "private, max-age=300", "x-content-type-options": "nosniff"}
        return Response(found.content, media_type=kind, headers=headers)

    async def settings_form(request: Request) -> Response:
        module = module_of(request)
        session = await settings_session(
            read, request, module, write=False, declared=service.declarations
        )
        if module in SETTINGS_TABS:
            return RedirectResponse(SETTINGS_TABS[module], status_code=303)
        version, stored = await shown(request, module)
        declared, groups = form_of(module)
        body = settings_form_html(
            declared,
            groups,
            stored,
            stored,
            version,
            f"{BASE}/settings/{module}",
            saved=bool(request.query_params.get("saved")),
            read_only=None
            if may_write_settings(session.rights, module)
            else read_only_note(module),
            pictures=await picture_choice(request, module, session, stored),
        )
        return await form_page(request, module, session, body)

    async def settings_save(request: Request) -> Response:
        module = module_of(request)
        session = await settings_session(
            read, request, module, write=True, declared=service.declarations
        )
        form = await request.form()
        declared, groups = form_of(module)
        try:
            version = int(str(form.get("settings_version", "")))
        except ValueError as exc:
            raise BadSettings("settings_version missing") from exc
        # Keep stored keys the form does not declare.
        _, stored = await shown(request, module)
        try:
            values = {**stored, **from_form(declared, form)}
            service.check_settings(module, values)
            await pictures.check(request.state.tenant["tenant_id"], declared, values, stored)
            # The zone first: tenants refusing it (the person's right) leaves the rest unsaved.
            # Only when the person changed it: a stale form posts the zone it was drawn with, and
            # sending that would put back a zone someone else set since.
            wanted = values.get(ZONE_KEY)
            was = form.get(f"was.{ZONE_KEY}")
            if module == ZONE_MODULE and isinstance(wanted, str) and (was is None or was != wanted):
                await zone.save(request, wanted)
            await service.put_settings(module, version, values, session.user_id)
        except NotSignedIn:
            raise  # the session ended before tenants answered: to sign-in (pages.not_signed_in)
        except KitError as exc:
            # The form again with what was typed, so nothing is lost (sheet 4, "Couldn't
            # save"). It compares with, and saves over, what is saved now: after a conflict, and
            # after a refused value too, since its version may be just as stale; a form that was
            # current keeps everything typed.
            version, stored = await shown(request, module)
            kept = kept_after_conflict(declared, form, typed(declared, form), stored)
            body = settings_form_html(
                declared,
                groups,
                kept,
                stored,
                version,
                f"{BASE}/settings/{module}",
                failed=failure(declared, exc),
                pictures=await picture_choice(request, module, session, kept),
            )
            return await form_page(request, module, session, body, exc.status)
        return RedirectResponse(f"{BASE}/settings/{module}?saved=1", status_code=303)

    return [
        Route("/settings", settings_index),
        Route("/settings/{module}", settings_form, methods=["GET"]),
        Route("/settings/{module}", settings_save, methods=["POST"]),
        Route("/settings/{module}/pictures/{asset_id}", picture, methods=["GET"]),
    ]
