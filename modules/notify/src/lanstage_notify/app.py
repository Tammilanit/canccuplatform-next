"""The ASGI app: `/internal/notify/` for modules, everything else behind tenant resolution."""

from __future__ import annotations

from urllib.parse import urlencode

from lanstage_kit import Health, KitError, NotSignedIn, ServiceIdentity, TenantResolver
from lanstage_kit.starlette import (
    install,
    install_service_identity,
    install_tenancy,
    sign_in_return,
)
from starlette.applications import Starlette
from starlette.middleware import Middleware
from starlette.requests import Request
from starlette.responses import JSONResponse, RedirectResponse, Response
from starlette.types import ASGIApp, Receive, Scope, Send

from . import (
    app_page,
    checkin,
    checkin_page,
    config,
    crew_test,
    custom_api,
    custom_pages,
    dev_cleanup,
    follows,
    front_door,
    health_box,
    inbox,
    language,
    language_page,
    me,
    me_summary,
    module_off,
    news_page,
    play_page,
    privacy_page,
    push,
    registry,
    schedule_page,
    status,
    subscriptions,
    topic_advanced,
    topic_pages,
    web,
)
from .deps import Deps


def create_app(
    d: Deps,
    health: Health,
    resolver: TenantResolver,
    service: ServiceIdentity,
    *,
    dev_tools: bool = False,
) -> ASGIApp:
    """`dev_tools`: a dev server's (`LANSTAGE_VERSION=dev`), with the test-run cleanup's paths."""
    dev = dev_cleanup.ROUTES if dev_tools else []
    private = Starlette(
        routes=registry.ROUTES
        + checkin.INTERNAL_ROUTES
        + follows.INTERNAL_ROUTES
        + status.INTERNAL_ROUTES
        + dev
    )
    private.state.deps = d
    install(private)
    install_service_identity(private, service)
    # /admin/topics/new before /admin/topics/{topic}: Starlette takes the first route that matches.
    pages = (
        custom_pages.ROUTES
        + crew_test.PAGE_ROUTES
        + topic_advanced.ROUTES
        + topic_pages.ROUTES
        + web.ROUTES
        + checkin_page.ROUTES
        + privacy_page.ROUTES
        + play_page.ROUTES
        + schedule_page.ROUTES
        + news_page.ROUTES
        + app_page.ROUTES
        + language_page.ROUTES
        + front_door.ROUTES
    )
    api = (
        config.ROUTES
        + custom_api.ROUTES
        + inbox.ROUTES
        + checkin.ROUTES
        + push.ROUTES
        + subscriptions.ROUTES
        + me.ROUTES
        + me_summary.ROUTES
        + follows.ROUTES
        + health_box.ROUTES
        + crew_test.API_ROUTES
    )
    public = Starlette(routes=api + pages)
    # Starlette's slash redirects would drop the /notify prefix Caddy strips.
    public.router.redirect_slashes = False
    public.state.deps = d
    public.state.tenants = resolver  # the event the shell's header names (web.event_of)
    install(public, health, error_response=_page_error)
    install_tenancy(public, resolver, error_response=_page_error)
    # Appended after tenancy, so inside it: it reads the event's flags (#745).
    public.user_middleware.append(Middleware(module_off.ModuleOff))
    public.user_middleware.append(Middleware(language.KeepChoice))
    # After install(), so it replaces the kit's handler for NotSignedIn.
    public.add_exception_handler(NotSignedIn, _not_signed_in)

    # The service worker is the hostname's, event or not (web.worker): it skips tenancy too.
    worker = Starlette(routes=web.WORKER_ROUTES)

    async def app(scope: Scope, receive: Receive, send: Send) -> None:
        # Tenancy would 404 the internal callers' host (`notify:8080`): they skip it.
        is_http = scope["type"] == "http"
        if is_http and scope["path"] == "/sw.js":
            await worker(scope, receive, send)
            return
        is_internal = is_http and scope["path"].startswith("/internal/")
        await (private if is_internal else public)(scope, receive, send)

    return app


def _is_page(request: Request) -> bool:
    return request.url.path.startswith("/admin/")


async def _not_signed_in(request: Request, exc: Exception) -> Response:
    """The API answers 401 (contracts/notify.md); a page sends the browser to sign in."""
    assert isinstance(exc, NotSignedIn)
    if not _is_page(request):
        return JSONResponse(exc.to_body(), status_code=exc.status)
    back = sign_in_return(request, web.BASE, f"{web.BASE}/admin/topics")
    return RedirectResponse(f"{web.SIGN_IN}?{urlencode({'next': back})}", status_code=303)


async def _page_error(request: Request, exc: KitError) -> Response | None:
    """A page gets its errors as a page, the API as the kit's JSON body (None)."""
    if request.url.path == checkin_page.PATH.removeprefix("/notify"):
        return await checkin_page.error_page(request, exc)
    if request.url.path == "/":
        return await front_door.error_page(request, exc)
    return await web.error_page(request, exc) if _is_page(request) else None
