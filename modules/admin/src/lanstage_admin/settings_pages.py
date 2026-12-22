"""The Settings pages: the list of parts (`/admin/settings`) and each part's form, whose save
writes the part's settings and, for admin's own, the event record's time zone (#891)."""

from __future__ import annotations

from datetime import UTC, datetime

from lanstage_kit import KitError, NotSignedIn
from lanstage_kit.rights import Session
from lanstage_kit.ui import esc
from starlette.requests import Request
from starlette.responses import RedirectResponse, Response
from starlette.routing import Route

from .access_pages import access_row
from .alert_settings import GROUP as ALERTS_GROUP
from .auth import Auth
from .auth_routes import Need
from .declarations import Group, Setting
from .event_zone import KEY as ZONE_KEY
from .event_zone import MODULE as ZONE_MODULE
from .event_zone import EventZone, with_zone
from .forms import from_form, typed
from .pages import BASE, MODULE_ICONS, SETTINGS_TABS, event_of, page, part_name
from .service import BadSettings, Service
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


def settings_routes(service: Service, auth: Auth, need: Need, zone: EventZone) -> list[Route]:
    async def shown(request: Request, module: str) -> tuple[int, dict[str, object]]:
        """A part's version and its values as saved; admin's with the event record's zone."""
        version, stored = await service.store.get_settings(module)
        event_zone = await zone.read(request) if module == ZONE_MODULE else None
        return version, with_zone(module, stored, event_zone)

    async def settings_index(request: Request) -> Response:
        session = await need(request, "admin.settings.read")
        event = await event_of(request)
        tz, now = (event.time_zone if event else "UTC"), datetime.now(UTC)
        changed = await service.store.last_changed()
        recent = await service.store.recent_changes(SHOWN_CHANGES)
        # A loaded profile can set a module that declares nothing (pizza): it still has a name.
        parts = [*service.declarations, *(c.module for c in recent)]
        groups = {m: part_name(m, settings=True) for m in parts}
        rows = [access_row(request.state.tenant)]
        for m, declared in service.declarations.items():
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

    async def settings_form(request: Request) -> Response:
        module = module_of(request)
        session = await need(request, "admin.settings.read")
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
        )
        return await form_page(request, module, session, body)

    async def settings_save(request: Request) -> Response:
        module = module_of(request)
        session = await need(request, "admin.settings.write")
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
            )
            return await form_page(request, module, session, body, exc.status)
        return RedirectResponse(f"{BASE}/settings/{module}?saved=1", status_code=303)

    return [
        Route("/settings", settings_index),
        Route("/settings/{module}", settings_form, methods=["GET"]),
        Route("/settings/{module}", settings_save, methods=["POST"]),
    ]
