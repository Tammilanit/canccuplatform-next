"""The ASGI app: `/internal/agenda/` for modules, everything else behind tenant resolution; the
hostname names the event."""

from __future__ import annotations

from urllib.parse import urlencode

from lanstage_kit import Health, IpMode, KitError, NotSignedIn, ServiceIdentity, TenantResolver
from lanstage_kit.starlette import (
    install,
    install_service_identity,
    install_tenancy,
    sign_in_return,
)
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import JSONResponse, RedirectResponse, Response
from starlette.types import ASGIApp, Receive, Scope, Send

from . import (
    announce,
    delay_pages,
    dev_cleanup,
    edit_pages,
    edits,
    internal,
    item_pages,
    items,
    kinds,
    pages,
    quickadd,
    readiness,
    template_pages,
    undo,
    web,
)
from .deps import Deps


def create_app(
    d: Deps,
    health: Health,
    resolver: TenantResolver,
    service: ServiceIdentity,
    ip_mode: IpMode | None = None,
    *,
    dev_tools: bool = False,
) -> ASGIApp:
    """`dev_tools`: a dev server's (`LANSTAGE_VERSION=dev`), with the test-run cleanup's paths."""
    del ip_mode  # the resolver carries it
    private = Starlette(
        routes=internal.ROUTES + readiness.ROUTES + (dev_cleanup.ROUTES if dev_tools else [])
    )
    private.state.deps = d
    private.state.tenants = resolver
    install(private)
    install_service_identity(private, service)
    # /items/new before /items/{item_id}: Starlette takes the first route that matches.
    routes = (
        items.ROUTES
        + edits.ROUTES
        + announce.ROUTES
        + kinds.ROUTES
        + item_pages.ROUTES
        + delay_pages.ROUTES
        + edit_pages.ROUTES
    )
    routes += pages.ROUTES + quickadd.ROUTES + template_pages.ROUTES + undo.ROUTES + web.ROUTES
    app = Starlette(routes=routes)
    # Starlette's slash redirects would drop the /agenda prefix Caddy strips.
    app.router.redirect_slashes = False
    app.state.deps = d
    app.state.tenants = resolver  # the event the shell's header names (web.event_of)
    install(app, health, error_response=_page_error)
    install_tenancy(app, resolver)
    # After install(), so it replaces the kit's handler for NotSignedIn.
    app.add_exception_handler(NotSignedIn, _not_signed_in)

    async def dispatch(scope: Scope, receive: Receive, send: Send) -> None:
        # Tenancy would 404 the internal callers' host (`agenda:8080`): they skip it.
        is_internal = scope["type"] == "http" and scope["path"].startswith("/internal/")
        await (private if is_internal else app)(scope, receive, send)

    return dispatch


async def _not_signed_in(request: Request, exc: Exception) -> Response:
    """The API answers 401 (contracts/agenda.md); a page sends the browser to sign in."""
    if request.url.path.startswith("/api/"):
        assert isinstance(exc, NotSignedIn)
        return JSONResponse(exc.to_body(), status_code=exc.status)
    back = sign_in_return(request, web.BASE, f"{web.BASE}/")
    return RedirectResponse(f"{web.SIGN_IN}?{urlencode({'next': back})}", status_code=303)


async def _page_error(request: Request, exc: KitError) -> Response | None:
    """A page gets its errors as a page, the API as the kit's JSON body (None)."""
    if request.url.path.startswith("/api/"):
        return None
    return await web.error_page(request, exc)
