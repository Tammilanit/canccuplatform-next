"""HTTP surface: the admin API (contracts/admin.md) and the server-rendered pages."""

from __future__ import annotations

import hashlib
import logging
from collections.abc import Iterable
from functools import partial

from lanstage_kit import (
    KitError,
    NotSignedIn,
    ServiceForbidden,
    ServiceIdentity,
    TenantResolver,
    is_tenant_id,
    tenant_scope,
)
from lanstage_kit.access import modules_off
from lanstage_kit.rights import Session, session_id_from_cookie
from lanstage_kit.starlette import install, install_service_identity
from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import profile as prof
from .account_pages import account_routes
from .alert_api import alert_routes, guard_settings
from .alert_engine import AlertEngine, NoOthers
from .alert_pages import alert_pages
from .alert_platform_bot import platform_bot_routes
from .alert_store import MemoryAlertStore
from .alert_webhook_api import delivery_routes, webhook_routes
from .alert_webhook_page import webhook_page_routes
from .auth import Auth
from .auth_routes import Authorize, OnEvent, OriginCheck, Viewer, auth_routes
from .dev_sign_in import DevSignIn, dev_routes
from .event_owners import TenantsApi, ThemingApi
from .event_pages import event_routes
from .event_zone import KEY as ZONE_KEY
from .event_zone import MODULE as ZONE_MODULE
from .event_zone import EventZone
from .find import find_routes
from .fix_actions import FixActions
from .fix_api import fix_routes
from .fix_pages import fix_pages
from .health import HealthWatch
from .home_routes import home_routes
from .internal_people import internal_routes
from .pages import (
    BASE,
    not_signed_in,
    page_error_handler,
    static_script,
    static_ui_css,
    static_ui_find_js,
    static_ui_undo_js,
)
from .parts_api import PartsApi
from .people_pages import people_routes
from .pictures import ScreenPictures
from .platform_sign_in import PlatformHost
from .presets import PRESETS
from .profile_pages import profile_routes
from .profile_stage import capped_body
from .roles import RIGHTS_WRITE
from .service import BadSettings, Service, SettingsGuard
from .settings_access import settings_session
from .settings_pages import module_of, settings_routes
from .sign_in_words import visitor_language
from .stack_pages import stack_pages
from .tenancy import TenantPaths

log = logging.getLogger("lanstage.admin")


def create_app(
    service: Service,
    watch: HealthWatch,
    authorize: Authorize,
    auth: Auth,
    resolver: TenantResolver,
    on_event: OnEvent | None = None,
    *,
    identity: ServiceIdentity,
    viewer: Viewer | None = None,
    tenants_api: TenantsApi | None = None,
    theming_api: ThemingApi | None = None,
    dev: DevSignIn | None = None,
    alerts: AlertEngine | None = None,
    fixes: FixActions | None = None,
    parts_api: PartsApi | None = None,
) -> Starlette:
    """`viewer` reads a cookie's session as the kit does, for pages that need no right; without
    it, admin's own sessions. `tenants_api` reads and saves Event access as the person;
    `theming_api` reads the event's theme for the Event page's Look."""

    zone = EventZone(tenants_api)
    pictures = ScreenPictures.of(parts_api, identity)
    if alerts is None:  # tests that need no alerts: an engine that asks no other module

        async def no_settings(tenant: str) -> dict[str, object]:
            return {}

        async def no_audit(*_: object) -> None:
            return None

        alerts = AlertEngine(
            MemoryAlertStore(), service.bus, NoOthers(), no_settings, no_audit, auth.now
        )

    engine = alerts

    def guard(session: Session) -> SettingsGuard:
        return partial(guard_settings, engine, service, session, refuse=False)

    async def need(request: Request, right: str) -> Session:
        return await authorize(request.headers.get("cookie"), right)

    async def read_session(cookie: str | None) -> Session:
        session = await (viewer(cookie) if viewer else auth.session(session_id_from_cookie(cookie)))
        # A platform session: admin answers it only on the superadmin hostname, whose sign-in is
        # all that answers there (platform_sign_in.py); these pages never serve it (#1301).
        if session.superadmin:
            raise NotSignedIn("sign in on this event's hostname")
        return session

    async def platform_session(request: Request) -> Session:
        """A superadmin's session, on the superadmin hostname only (#1301): elsewhere the
        platform's paths are not there."""
        if auth.platform is None or not auth.platform.on_host(request):
            raise KitError("Not found.", status=404, code="not_found")
        cookie = session_id_from_cookie(request.headers.get("cookie"))
        return await auth.session(cookie, platform=True)

    async def event_flags(tenant: str) -> dict[str, bool]:
        context = await resolver.by_id(tenant)
        return dict(context["flags"]) if context else {}

    async def event_off(tenant: str) -> tuple[str, ...]:
        return modules_off(await event_flags(tenant))

    # The engine's alerts leave out the parts switched off for an event (#745).
    engine.off = event_off

    async def event_time_zone(tenant: str) -> str:
        context = await resolver.by_id(tenant)
        return str(context["time_zone"]) if context else "UTC"

    # --- API
    async def zone_of(request: Request, module: str) -> str | None:
        return await zone.read(request) if module == ZONE_MODULE else None

    async def get_settings(request: Request) -> Response:
        module = module_of(request)
        await settings_session(
            read_session, request, module, write=False, declared=service.declarations
        )
        return JSONResponse(await service.get_settings(module, zone=await zone_of(request, module)))

    async def internal_settings(request: Request) -> Response:
        """A module's own settings for the tenant it serves; no hostname names the tenant on
        admin's internal address, so the kit sends it (contracts/admin.md, Settings)."""
        module = module_of(request)
        # The middleware verified the caller; a module reads only its own settings, and admin's,
        # which hold the event's language every module's pages follow (contracts/admin.md).
        if module not in (request.state.service, "admin"):
            raise ServiceForbidden(f"module {request.state.service} reads only its own settings")
        tenant = request.query_params.get("tenant_id", "")
        if not is_tenant_id(tenant):
            raise KitError("tenant_id: a tenant id", status=400, code="invalid_request")
        # Admin's carries the event record's zone, as the kit's TenantContext gives it (#891).
        context = await resolver.by_id(tenant) if module == ZONE_MODULE else None
        with tenant_scope(tenant):
            return JSONResponse(
                await service.get_settings(module, zone=context["time_zone"] if context else None)
            )

    async def internal_patch_settings(request: Request) -> Response:
        """A module writes some of its own settings for the tenant it serves, for settings that
        are the same values as something it stores (contracts/admin.md, Settings)."""
        module = module_of(request)
        if request.state.service != module:
            raise ServiceForbidden(f"module {request.state.service} writes only its own settings")
        tenant = request.query_params.get("tenant_id", "")
        if not is_tenant_id(tenant):
            raise KitError("tenant_id: a tenant id", status=400, code="invalid_request")
        try:
            body = await request.json()
        except ValueError:
            body = None
        if (
            not isinstance(body, dict)
            or not isinstance(body.get("values"), dict)
            or not body["values"]
            or not isinstance(body.get("settings_version"), int)
            or isinstance(body["settings_version"], bool)
            or not isinstance(body.get("actor_user_id"), str)
            or not body["actor_user_id"]
        ):
            raise BadSettings("body needs settings_version, values and actor_user_id")
        # The caller refuses its own writes on an archived event first; this holds when it does
        # not (contracts/admin.md, Settings).
        context = await resolver.by_id(tenant)
        if context is None:
            raise KitError("no such tenant", status=404, code="not_found")
        if context["status"] == "archived":
            raise KitError("the event is archived", status=409, code="event_archived")
        with tenant_scope(tenant):
            return JSONResponse(
                await service.patch_settings(
                    module, body["settings_version"], body["values"], body["actor_user_id"]
                )
            )

    async def theming_tenant(request: Request) -> str:
        """The tenant of an internal profile read: only theming asks, and only for an event the
        tenants module knows (contracts/admin.md, Profile)."""
        if request.state.service != "theming":
            raise ServiceForbidden(f"module {request.state.service} may not read the profile")
        tenant = request.query_params.get("tenant_id", "")
        if not is_tenant_id(tenant):
            raise KitError("tenant_id: a tenant id", status=400, code="invalid_request")
        if await resolver.by_id(tenant) is None:
            raise KitError("no such tenant", status=404, code="not_found")
        return tenant

    async def internal_profile_theme(request: Request) -> Response:
        with tenant_scope(await theming_tenant(request)):
            return JSONResponse(await service.profile_theme())

    async def internal_profile_logo(request: Request) -> Response:
        with tenant_scope(await theming_tenant(request)):
            logo = await service.profile_logo()
        if logo is None:
            raise KitError("the profile names no main logo", status=404, code="not_found")
        # The hash lets theming tell whether these bytes are the ones `/profile/theme` named.
        etag = f'"{hashlib.sha256(logo).hexdigest()}"'
        return Response(logo, media_type="application/octet-stream", headers={"ETag": etag})

    async def put_settings(request: Request) -> Response:
        module = module_of(request)
        session = await settings_session(
            read_session, request, module, write=True, declared=service.declarations
        )
        body = await request.json()
        if (
            not isinstance(body, dict)
            or not isinstance(body.get("values"), dict)
            or not isinstance(body.get("settings_version"), int)
        ):
            raise BadSettings("body needs settings_version and values")
        values = body["values"]
        service.check_settings(module, values)
        _, stored = await service.store.get_settings(module)
        await pictures.check(
            request.state.tenant["tenant_id"], service.declarations.get(module, []), values, stored
        )
        if module == ZONE_MODULE:  # admin's own: its alert settings need their right (O4)
            values = await guard_settings(
                engine, service, session, body["settings_version"], values, refuse=True
            )
        wanted = values.get(ZONE_KEY) if module == ZONE_MODULE else None
        was = body.get("was")  # optional: the values as the caller read them, as the form's was.*
        unchanged = isinstance(was, dict) and was.get(ZONE_KEY) == wanted
        if isinstance(wanted, str) and not unchanged:  # first, as the form does
            await zone.save(request, wanted)
        return JSONResponse(
            await service.put_settings(
                module,
                body["settings_version"],
                values,
                session.user_id,
                zone=await zone_of(request, module),
            )
        )

    async def get_profile(request: Request) -> Response:
        session = await need(request, "admin.profile.read")
        data = await service.export_zip(session.user_id, await zone.read(request))
        return Response(data, media_type="application/zip")

    async def put_profile(request: Request) -> Response:
        session = await need(request, "admin.profile.write")
        body = await capped_body(request, prof.MAX_ZIP_BYTES)
        return JSONResponse(
            await service.import_zip(
                body, session.user_id, lambda z: zone.save(request, z), guard(session)
            )
        )

    async def rights_presets(request: Request) -> Response:
        await need(request, RIGHTS_WRITE)
        return JSONResponse({"presets": [p.to_json() for p in PRESETS]})

    # --- pages

    async def names_of(ids: Iterable[str]) -> dict[str, str]:
        found = {i: await auth.user(i) for i in ids}
        return {i: u.name for i, u in found.items() if u is not None}

    async def health_note(request: Request) -> Response:
        """The Health menu note for every organiser shell (admin's shell.js draws it): the watch's
        latest check only, as every page of every module asks."""
        await need(request, "admin.health.read")
        note = watch.latest.menu_note() if watch.latest else None
        status, text = note or ("ok", "")
        return JSONResponse({"status": status, "text": text})

    app = Starlette(
        routes=[
            Route("/api/admin/settings/{module}", get_settings, methods=["GET"]),
            Route("/api/admin/settings/{module}", put_settings, methods=["PUT"]),
            Route("/internal/admin/settings/{module}", internal_settings, methods=["GET"]),
            Route("/internal/admin/settings/{module}", internal_patch_settings, methods=["PATCH"]),
            Route("/internal/admin/profile/theme", internal_profile_theme, methods=["GET"]),
            Route("/internal/admin/profile/logo", internal_profile_logo, methods=["GET"]),
            *internal_routes(auth, resolver),
            *dev_routes(dev, on_event),
            Route("/api/admin/profile", get_profile, methods=["GET"]),
            Route("/api/admin/profile", put_profile, methods=["PUT"]),
            Route("/api/admin/health/note", health_note, methods=["GET"]),
            Route("/api/admin/rights/presets", rights_presets, methods=["GET"]),
            *home_routes(read_session, tenants_api, parts_api, alerts, auth.users),
            *alert_routes(alerts, service, need, platform_session, event_time_zone),
            *webhook_routes(alerts, need),
            *delivery_routes(alerts),
            *platform_bot_routes(alerts, auth, watch),
            *settings_routes(service, auth, read_session, zone, pictures),
            *find_routes(service, read_session),
            *alert_pages(
                alerts,
                service,
                need,
                platform_session,
                watch,
                event_time_zone,
                event_flags,
                names_of,
                fixes,
            ),
            *webhook_page_routes(alerts, need),
            *stack_pages(alerts, platform_session, watch, names_of, fixes),
            *fix_routes(fixes, need, platform_session),
            *fix_pages(fixes, platform_session, names_of),
            Route("/static/ui.css", static_ui_css, methods=["GET"]),
            Route("/static/undo.js", static_ui_undo_js, methods=["GET"]),
            Route("/static/find.js", static_ui_find_js, methods=["GET"]),
            Route("/static/{name}.js", static_script, methods=["GET"]),
            *profile_routes(service, auth, need, zone, guard, theming_api),
            *auth_routes(
                auth, authorize, on_event, viewer, partial(visitor_language, store=service.store)
            ),
            *people_routes(auth, need, on_event),
            *account_routes(auth, read_session, on_event),
            *event_routes(
                need,
                tenants_api,
                auth.users,
                service.declarations,
                parts_api,
                alerts.clock,
                service=service,
                theming=theming_api,
            ),
        ]
    )
    # Added before install(): Starlette wraps each later middleware around the earlier ones,
    # so the kit's correlation middleware also covers the origin check's 403.
    app.state.tenants = resolver  # the event the shell's header names (pages.event_of)
    app.state.health_watch = watch  # the menu's note on Health (pages.page)
    platform_origin = auth.platform.origin if auth.platform else None
    # A superadmin's Platform entry in an event's header (#744): Stack health on its hostname.
    app.state.platform_href = f"{platform_origin}{BASE}/stack" if platform_origin else None
    app.add_middleware(OriginCheck, origin=auth.public_origin, platform_origin=platform_origin)
    # Outside the origin check: off the tailnet, the superadmin hostname says nothing else.
    app.add_middleware(PlatformHost, platform=auth.platform)
    install(app, watch.own, error_response=page_error_handler(read_session))
    # Innermost, as the kit's install_tenancy places it: the correlation id and the origin check
    # cover its 404s, and settings and profile handlers run inside the request's tenant.
    app.user_middleware.append(Middleware(TenantPaths, resolver=resolver))
    install_service_identity(app, identity)
    app.add_exception_handler(NotSignedIn, not_signed_in)
    return app
