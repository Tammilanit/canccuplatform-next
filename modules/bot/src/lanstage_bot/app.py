"""The ASGI app: the contract's `/api/bot/` paths behind tenant resolution (the hostname names the
event), the Discord page (pages.py; Caddy serves it under /bot/ and strips the prefix), and
`/health`. Platform hostnames are served too: the install callback answers on the
central sign-in host and the superadmin's unbind on the superadmin hostname; every event path
answers 404 there (access.tenant_of). `/internal/bot/` is for the other modules of the stack, behind
the kit's service identity and outside tenant resolution."""

from __future__ import annotations

from typing import Any

from lanstage_kit import Health, NotSignedIn, ServiceIdentity, TenantResolver
from lanstage_kit.starlette import install, install_service_identity, install_tenancy
from starlette.applications import Starlette
from starlette.types import ASGIApp, Receive, Scope, Send

from . import (
    admin_status,
    bind,
    clone,
    connection,
    credentials,
    dev_cleanup,
    dev_dms,
    finals_connection,
    finals_internal,
    guild,
    page_web,
    pages,
    platform_guild,
    presence_paths,
    providers,
    purposes,
    readiness,
    reconnect,
    setup_check,
    stats,
    templates,
)
from .deps import Deps


def create_app(
    d: Deps,
    health: Health,
    resolver: TenantResolver,
    service: ServiceIdentity,
    *,
    dev_tools: bool = False,
    match_voice: Any = None,
) -> ASGIApp:
    """`dev_tools`: a dev server's (`LANSTAGE_VERSION=dev`), with the test-run cleanup's paths,
    which release rooms through `match_voice`."""
    dev = dev_cleanup.ROUTES if dev_tools and match_voice is not None else []
    private = Starlette(
        routes=[
            *presence_paths.ROUTES,
            *stats.INTERNAL,
            *reconnect.ROUTES,
            *admin_status.ROUTES,
            *readiness.ROUTES,
            *finals_internal.ROUTES,
            *dev,
        ]
    )
    private.state.match_voice = match_voice
    private.state.deps = d
    private.state.tenants = resolver
    install(private)
    install_service_identity(private, service)
    routes = [
        *connection.ROUTES,
        *credentials.ROUTES,
        *bind.ROUTES,
        *guild.ROUTES,
        *clone.ROUTES,
        *providers.ROUTES,
        *finals_connection.ROUTES,
        *templates.ROUTES,
        *purposes.ROUTES,
        *platform_guild.ROUTES,
        *setup_check.ROUTES,
        *stats.ROUTES,
        *presence_paths.PUBLIC,
        *dev_dms.ROUTES,
        *pages.ROUTES,
    ]
    app = Starlette(routes=routes)
    # Starlette's slash redirects would drop the /bot prefix Caddy strips.
    app.router.redirect_slashes = False
    app.state.deps = d
    install(app, health, error_response=page_web.page_error)
    install_tenancy(app, resolver, platform_hosts="serve", error_response=page_web.page_error)
    # After install(), so it replaces the kit's handler for NotSignedIn on a page.
    app.add_exception_handler(NotSignedIn, page_web.not_signed_in)

    # The page's own files are the same for every hostname, one no event claims too (#1713).
    static = Starlette(routes=page_web.ROUTES)
    install(static, error_response=page_web.page_error)

    async def dispatch(scope: Scope, receive: Receive, send: Send) -> None:
        # Tenancy would 404 the internal callers' host (`bot:8080`): they skip it.
        path = scope["path"] if scope["type"] == "http" else ""
        target = private if path.startswith("/internal/") else app
        await (static if path.startswith("/static/") else target)(scope, receive, send)

    return dispatch
