"""Sign-in HTTP surface: the session API (contracts/admin.md) and the sign-in pages."""

from __future__ import annotations

import html
from collections.abc import Awaitable, Callable
from urllib.parse import parse_qsl, urlencode, urlsplit

from lanstage_kit import Event, KitError, NotSignedIn, OriginRefused, check_origin, error_body
from lanstage_kit.resolve import normalize_host
from lanstage_kit.rights import SESSION_COOKIE, Session, session_id_from_cookie
from lanstage_kit.ui import notice
from lanstage_kit.web_security import SAFE_METHODS
from starlette.requests import Request
from starlette.responses import JSONResponse, RedirectResponse, Response
from starlette.routing import Route
from starlette.types import ASGIApp, Receive, Scope, Send

from . import sign_in_views as views
from .auth import ABSOLUTE, FLOW_LIFETIME, Auth
from .pages import BASE, event_of, front, page
from .platform_sign_in import serves_return_path
from .sign_in_words import ENGLISH, TEXTS, refusal
from .urls import safe_return_path

Authorize = Callable[[str | None, str], Awaitable[Session]]
# The request's session when it holds the right (app.create_app's `need`); refuses otherwise.
Need = Callable[[Request, str], Awaitable[Session]]
OnEvent = Callable[[Event], Awaitable[None]]
Viewer = Callable[[str | None], Awaitable[Session]]
# The language the sign-in page visitors meet speaks (sign_in_words.visitor_language, #1655).
Language = Callable[[Request], Awaitable[str]]
FLOW_COOKIE = "lanstage_sign_in"
FLOW_PATH = f"{BASE}/sign-in"
# The superadmin hostname's first page: Stack health, which carries Sign out (#1589).
PLATFORM_HOME = f"{BASE}/stack"
CALLBACK_PATH = f"{FLOW_PATH}/callback"  # the redirect URI registered with Discord
CANCELLED = ("signin", "cancelled")
CANCELLED_CODE = "sign_in_cancelled"


def unmark(back: str | None) -> tuple[str | None, bool]:
    """The return path without the cancelled marker, and whether it carried one. A module page
    that needs a session sends the marked address straight back here as `next`."""
    if not back:
        return back, False
    rest, _, fragment = back.partition("#")
    path, _, query = rest.partition("?")
    pairs = parse_qsl(query, keep_blank_values=True)
    kept = [p for p in pairs if p != CANCELLED]
    if len(kept) == len(pairs):
        return back, False
    unmarked = path + (f"?{urlencode(kept)}" if kept else "")
    return unmarked + (f"#{fragment}" if fragment else ""), True


class OriginCheck:
    """Refuses a state-changing page request whose Origin is not that of the hostname it came to
    (CSRF): the superadmin hostname's own there, the public URL's elsewhere, and without a public
    URL the request's own host, as the kit's check compares it (#1450).

    SameSite=Lax already keeps the session cookie off cross-site POSTs; this also covers
    same-site neighbours. A request without Origin passes. The API keeps to its contract's
    error codes, so it relies on SameSite alone until the contract names `bad_origin`.
    """

    def __init__(
        self, app: ASGIApp, origin: str | None, platform_origin: str | None = None
    ) -> None:
        self.app = app
        self.origin = origin
        # The superadmin hostname's own pages post from there (platform_sign_in.py, #1301).
        self.platform_origin = platform_origin
        self.platform_host = (
            normalize_host(urlsplit(platform_origin).netloc) if platform_origin else None
        )

    def allowed(self, sent: str, host: str | None) -> bool:
        if self.platform_host is not None and normalize_host(host) == self.platform_host:
            return sent == self.platform_origin
        if self.origin:
            return sent == self.origin
        try:
            check_origin("POST", "/", sent, host)
        except OriginRefused:
            return False
        return True

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            scope["type"] == "http"
            and scope["method"] not in SAFE_METHODS
            and not scope["path"].startswith("/api/")
        ):
            headers = dict(scope["headers"])
            sent, host = headers.get(b"origin"), headers.get(b"host")
            if sent is not None and not self.allowed(
                sent.decode("latin-1"), host.decode("latin-1") if host else None
            ):
                body = error_body("bad_origin", "request from another site refused")
                await JSONResponse(body, status_code=403)(scope, receive, send)
                return
        await self.app(scope, receive, send)


async def english(request: Request) -> str:
    return "en"


def auth_routes(
    auth: Auth,
    authorize: Authorize,
    on_event: OnEvent | None,
    viewer: Viewer | None,
    language: Language = english,
) -> list[Route]:
    def session_id(request: Request) -> str | None:
        return session_id_from_cookie(request.headers.get("cookie"))

    def on_platform(request: Request) -> bool:
        """The superadmin hostname, whose sign-in binds sessions to the platform (#1301)."""
        return auth.platform is not None and auth.platform.on_host(request)

    def return_path(request: Request, raw: object) -> str | None:
        """Where the sign-in may send the browser on: a path on this site, and on the superadmin
        hostname only one it serves, so `next=/admin/people` cannot land on a 404 there."""
        back = safe_return_path(raw if isinstance(raw, str) else None)
        if back and on_platform(request) and not serves_return_path(back):
            return None
        return back

    def binding(request: Request) -> bool | None:
        return auth.platform.binding(request) if auth.platform else None

    def secure(request: Request) -> bool:
        # The superadmin hostname is https on the tailnet, whatever LANSTAGE_PUBLIC_URL says.
        return on_platform(request) or auth.secure_cookies

    def clear_session(request: Request, response: Response) -> Response:
        response.delete_cookie(
            SESSION_COOKIE, path="/", secure=secure(request), httponly=True, samesite="lax"
        )
        return response

    async def failed(request: Request, exc: KitError) -> Response:
        """The sign-in page again, with what went wrong said above its button."""
        return await sign_in_card(request, exc, exc.status)

    async def sign_in_card(
        request: Request, exc: KitError | None = None, status: int = 200
    ) -> Response:
        back, cancelled = unmark(return_path(request, request.query_params.get("next")))
        hidden = f'<input type=hidden name=next value="{html.escape(back)}">' if back else ""
        if on_platform(request):
            # The platform's own sign-in stays English, and a superadmin reads its reason as is.
            warning = notice("warn", "Sign-in didn't finish", exc.message) if exc else ""
            ready = auth.platform is not None and auth.platform.discord is not None
            platform_card = views.platform_sign_in_card(ready=ready, warning=warning, hidden=hidden)
            return await front(request, "Superadmin sign-in", platform_card, status, platform=True)
        lang = await language(request)
        say = TEXTS.words(lang)
        code = exc.code if exc else CANCELLED_CODE if cancelled else None
        warning = notice("warn", say("failed.title"), refusal(say, code)) if code else ""
        event = await event_of(request)
        card = views.sign_in_card(
            say,
            archived=event is not None and event.status == "archived",
            ready=auth.discord is not None,
            warning=warning,
            hidden=hidden,
        )
        if not await auth.store.has_owner():
            card += views.first_start_line(say)
        return await front(request, say("sign_in.title"), card, status, lang=lang)

    async def to_discord(
        request: Request, claim_hash: str | None, return_path: str | None = None
    ) -> Response:
        url, nonce = await auth.start(claim_hash, return_path, platform=on_platform(request))
        response = RedirectResponse(url, status_code=303)
        response.set_cookie(
            FLOW_COOKIE,
            nonce,
            max_age=int(FLOW_LIFETIME.total_seconds()),
            path=FLOW_PATH,
            secure=secure(request),
            httponly=True,
            samesite="lax",  # Lax still sends it on Discord's top-level redirect back
        )
        return response

    # --- API
    async def get_session(request: Request) -> Response:
        body = await auth.session_body(session_id(request), platform=binding(request))
        return JSONResponse(body)

    async def sign_out_api(request: Request) -> Response:
        await auth.sign_out(session_id(request))
        return clear_session(request, Response(status_code=204))

    # --- pages
    async def sign_in_page(request: Request) -> Response:
        """The card for the browser's state: signed in (on to the pages, on the superadmin
        hostname to Stack health, or "No role yet"), a session that ended by itself ("You were
        signed out"), or none (Discord's button)."""
        back = return_path(request, request.query_params.get("next"))
        sid = session_id(request)
        if sid is None:
            return await sign_in_card(request)
        try:
            session = await auth.session(sid, platform=on_platform(request))
        except NotSignedIn:
            lang = await language(request)
            say = TEXTS.words(lang)
            view = views.signed_out_view(say, back)
            shown = await page(request, say("signed_out.page"), view, plain=True, lang=lang)
            return clear_session(request, shown)
        if on_platform(request):
            return RedirectResponse(back or PLATFORM_HOME, status_code=303)
        if back or session.rights:
            return RedirectResponse(back or f"{BASE}/", status_code=303)
        event = await event_of(request)
        lang = await language(request)
        say = TEXTS.words(lang)
        card = views.no_role_card(say, session.user_name, event.name if event else None)
        return await front(request, say("no_role.page"), card, lang=lang)

    async def sign_in_start(request: Request) -> Response:
        back = return_path(request, (await request.form()).get("next"))
        try:
            return await to_discord(request, None, back)
        except KitError as exc:
            return await failed(request, exc)

    def clear_flow(request: Request, response: Response) -> Response:
        # The flow is used up whatever the outcome; its nonce has no further use.
        response.delete_cookie(
            FLOW_COOKIE, path=FLOW_PATH, secure=secure(request), httponly=True, samesite="lax"
        )
        return response

    async def callback(request: Request) -> Response:
        query = request.query_params
        if "error" in query:
            flow_back = await auth.cancelled(
                query.get("state", ""), request.cookies.get(FLOW_COOKIE)
            )
            back = return_path(request, flow_back)
            if back:
                path, _, fragment = back.partition("#")
                marked = f"{path}{'&' if '?' in path else '?'}signin=cancelled"
                marked += f"#{fragment}" if fragment else ""
                return clear_flow(request, RedirectResponse(marked, status_code=303))
            cancelled = KitError(
                ENGLISH(f"failed.{CANCELLED_CODE}"), status=400, code=CANCELLED_CODE
            )
            return clear_flow(request, await failed(request, cancelled))
        try:
            token, _, back = await auth.finish(
                query.get("state", ""),
                request.cookies.get(FLOW_COOKIE),
                query.get("code", ""),
                session_id(request),
                platform=on_platform(request),
            )
        except KitError as exc:
            return clear_flow(request, await failed(request, exc))
        home = PLATFORM_HOME if on_platform(request) else f"{BASE}/"
        # The flow kept what the start form posted; checked again here, where it is followed.
        to = return_path(request, back) or home
        response = clear_flow(request, RedirectResponse(to, status_code=303))
        response.set_cookie(
            SESSION_COOKIE,
            token,
            max_age=int(ABSOLUTE.total_seconds()),
            path="/",
            secure=secure(request),
            httponly=True,
            samesite="lax",
        )
        return response

    async def first_run_page(request: Request) -> Response:
        return await first_run_card(request)

    async def first_run_card(request: Request, warning: str = "", status: int = 200) -> Response:
        if await auth.store.has_owner():
            card = (
                "<h1>This platform has an owner</h1>"
                f'<a class="lanstage-button lanstage-button--primary lanstage-button--lg '
                f'lanstage-button--block" href="{BASE}/sign-in">Sign in</a>'
            )
        else:
            card = (
                '<p class="lanstage-overline">First start</p><h1>Become the owner</h1>'
                + (
                    warning
                    or '<p class="lanstage-muted">Enter the first-run code from admin\'s log, then'
                    " sign in with Discord: that Discord account becomes the owner.</p>"
                )
                + '<form method=post><div class="lanstage-field"><label '
                'class="lanstage-field__label"'
                ' for="lanstage-field-code">First-run code</label><input class="lanstage-input"'
                ' id="lanstage-field-code" name=code autocomplete=off required></div>'
                '<button class="lanstage-button lanstage-button--primary lanstage-button--lg '
                'lanstage-button--block">Continue with Discord</button></form>'
            )
        return await front(request, "First run", card, status)

    async def first_run_start(request: Request) -> Response:
        form = await request.form()
        try:
            claim = await auth.check_first_run_code(str(form.get("code", "")))
            return await to_discord(request, claim)
        except KitError as exc:
            warning = notice("warn", "That didn't work", exc.message)
            return await first_run_card(request, warning, exc.status)

    async def sign_out_page(request: Request) -> Response:
        await auth.sign_out(session_id(request))
        response = clear_session(request, RedirectResponse(f"{BASE}/sign-in", status_code=303))
        # The service worker's offline page holds this person's menu in Cache Storage
        # (static/sw.js), which only "storage" empties; it also drops the worker, which the next
        # signed-in page registers again (static/shell.js).
        response.headers["Clear-Site-Data"] = '"cache", "storage"'
        return response

    async def offline_page(request: Request) -> Response:
        try:
            cookie = request.headers.get("cookie")
            session: Session | None = await (
                viewer(cookie) if viewer else auth.session(session_id_from_cookie(cookie))
            )
        except NotSignedIn:
            session = None
        # The visitors' rule, as on the sign-in page: the worker fetches the copy with the
        # browser's cookie, so it is kept in the language its pages speak (#1698).
        lang = await language(request)
        say = TEXTS.words(lang)
        view = views.offline_view(say)
        return await page(
            request, say("offline.title"), view, session=session, plain=True, lang=lang
        )

    return [
        Route("/api/admin/session", get_session, methods=["GET"]),
        Route("/api/admin/session/sign-out", sign_out_api, methods=["POST"]),
        Route("/sign-in", sign_in_page, methods=["GET"]),
        Route("/sign-in", sign_in_start, methods=["POST"]),
        Route("/sign-in/callback", callback, methods=["GET"]),
        Route("/first-run", first_run_page, methods=["GET"]),
        Route("/first-run", first_run_start, methods=["POST"]),
        Route("/sign-out", sign_out_page, methods=["POST"]),
        Route("/offline", offline_page, methods=["GET"]),
    ]
