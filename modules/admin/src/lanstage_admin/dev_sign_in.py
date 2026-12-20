"""The dev sign-in (#1035; contracts/admin.md, Dev only: sign-in for dev tools): on a dev server,
a session as a simulated member or player, as the Test crew or as the crew lead, without Discord,
so dev tools and the tournament's test run (#1041) use the real pages and routes.

The guard, in this order: the version is `dev`, else 404 as if the paths did not exist; then
the caller. Through Caddy (`/api/admin/dev/…`) that is an address on the tailnet; on the internal
address (`/internal/admin/dev/…`, which Caddy never routes) the tournament's service identity.
Only `sim-<run>-<n>` and `test-crew` are made; an existing user only when asked for by
`existing_user`, and with no right beyond their own role's.
"""

from __future__ import annotations

import logging
import re
import secrets
from collections.abc import Awaitable, Callable, Sequence
from typing import Any

from lanstage_kit import Event, KitError, ServiceForbidden
from lanstage_kit.access import DEFAULT_TAILSCALE_CIDRS, ip_in_cidrs
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .auth import ABSOLUTE, Auth, digest
from .dev_sign_in_db import DevStore
from .presets import PRESETS
from .roles import ROLE_RIGHTS

log = logging.getLogger("lanstage.admin")

OnEvent = Callable[[Event], Awaitable[None]]

TEST_CREW = "test-crew"
TEST_CREW_NAME = "Test crew"
# Recorded as the actor of the rights changes; no user id looks like it (admin's are `u_…`).
ACTOR = "dev-sign-in"
# The test run's simulator is the tournament's (#1041), and its cleanup calls the revoke (#1034).
INTERNAL_CALLER = "tournament"

_preset = {p.id: frozenset(p.rights) for p in PRESETS}
# A player is a member who signs up: the tournament knows who plays, admin grants nothing for it.
ROLES: dict[str, frozenset[str]] = {
    "member": frozenset(),
    "player": frozenset(),
    "crew": _preset["tournament_crew"],
    "lead": _preset["tournament_lead"],
}
CREW_ROLES = ("crew", "lead")
FIELDS = frozenset({"run", "role", "user_id", "existing_user"})
RUN = re.compile(r"[a-z0-9]{1,24}")
SIM_USER = re.compile(r"sim-([a-z0-9]{1,24})-[0-9]{1,6}")


class NotOnTailnet(KitError):
    status = 403
    code = "not_on_tailnet"


def invalid(message: str) -> KitError:
    return KitError(message, status=400, code="invalid_request")


def caller_ip(request: Request) -> str | None:
    """The client as Caddy forwarded it: Caddy writes exactly one X-Forwarded-For (deploy/
    Caddyfile, `proxy`), so a list of several is not Caddy's and counts as no address. Without
    the header, the peer itself: another container, never on the tailnet."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded is not None:
        return None if "," in forwarded else forwarded.strip()
    return request.client.host if request.client else None


class DevSignIn:
    def __init__(
        self,
        auth: Auth,
        store: DevStore,
        version: str,
        tailnet: Sequence[str] = DEFAULT_TAILSCALE_CIDRS,
    ) -> None:
        self.auth = auth
        self.store = store
        self.version = version
        self.tailnet = tuple(tailnet)
        self.on_event: OnEvent | None = None
        """Admin's own rights cache (app.create_app's `on_event`), set with the routes."""

    def check_version(self) -> None:
        if self.version != "dev":
            raise KitError("not found", status=404, code="not_found")

    def check_tailnet(self, request: Request) -> None:
        if not ip_in_cidrs(caller_ip(request), self.tailnet):
            raise NotOnTailnet("the dev sign-in answers only on the tailnet")

    async def mint(self, body: Any) -> tuple[str, dict[str, Any]]:
        """A new session for what `body` asks; (the session id, the answer)."""
        if not isinstance(body, dict) or not set(body) <= FIELDS:
            raise invalid(f"a JSON object with {', '.join(sorted(FIELDS))} only")
        run = body.get("run")
        if not isinstance(run, str) or not RUN.fullmatch(run):
            raise invalid("run: 1 to 24 lower-case letters and digits")
        now = self.auth.now()
        existing = body.get("existing_user")
        if existing is not None:
            if set(body) != {"run", "existing_user"} or not isinstance(existing, str):
                raise invalid("existing_user comes alone, with its run")
            user = await self.store.existing(existing)
            if user is None:
                raise KitError("no such user", status=404, code="not_found")
        else:
            role, user_id = body.get("role"), body.get("user_id")
            if not isinstance(role, str) or role not in ROLES:
                raise invalid(f"role: one of {', '.join(ROLES)}")
            if role in CREW_ROLES:
                if user_id not in (None, TEST_CREW):
                    raise invalid(f"role {role}: only the user {TEST_CREW}")
                user = await self.store.ensure_user(TEST_CREW, TEST_CREW_NAME, now)
                await self.store.grant(user.id, run, ROLES[role], now)
                await self._changed(user.id)
            else:
                found = SIM_USER.fullmatch(user_id) if isinstance(user_id, str) else None
                if found is None or found.group(1) != run:
                    raise invalid(f"user_id: sim-{run}-<n> for role {role}")
                user = await self.store.ensure_user(found.group(0), found.group(0), now)
        session_id = secrets.token_urlsafe(32)
        await self.store.create_session(digest(session_id), user.id, run, now, now + ABSOLUTE)
        log.warning("dev sign-in: user %s, run %s", user.id, run)
        body = await self.auth.session_body(session_id)
        return session_id, {"session": session_id, **body}

    async def revoke(self, run: str) -> list[str]:
        if not RUN.fullmatch(run):
            raise invalid("run: 1 to 24 lower-case letters and digits")
        ended = await self.store.revoke(run)
        for user_id in ended:
            await self._changed(user_id)
        log.warning("dev sign-in: run %s revoked, %d users", run, len(ended))
        return ended

    async def _changed(self, user_id: str) -> None:
        """admin.rights.changed with the user's whole list now, which also drops every module's
        cached answer for them (and admin's own, through `on_event`)."""
        found = await self.auth.store.get_role(user_id)
        rights = ROLE_RIGHTS.get(found[1] or "", frozenset()) if found else frozenset()
        if self.auth.dev is not None and found is not None:
            rights |= await self.auth.dev.rights(user_id)
        event = await self.auth.bus.publish(
            "admin.rights.changed",
            {"user_id": user_id, "rights": sorted(rights), "actor_user_id": ACTOR},
            version=1,
            platform=True,  # as every role change until #52
        )
        if self.on_event is not None:
            await self.on_event(event)


def dev_routes(dev: DevSignIn | None, on_event: OnEvent | None) -> list[Route]:
    if dev is None:
        return []
    dev.on_event = on_event

    async def json_body(request: Request) -> Any:
        try:
            return await request.json()
        except ValueError as exc:
            raise invalid("a JSON object") from exc

    def internal(request: Request) -> None:
        # Defence in depth: Caddy hides /admin/internal/*, but a request that came through any
        # proxy carries X-Forwarded-For and is never the tournament's in-network call.
        if "x-forwarded-for" in request.headers:
            raise ServiceForbidden("the internal dev sign-in is not for proxied requests")
        # The middleware verified the signature; only the test run's own module may ask.
        if request.state.service != INTERNAL_CALLER:
            raise ServiceForbidden(f"module {request.state.service} may not sign in for dev")

    async def mint(request: Request) -> Response:
        dev.check_version()
        dev.check_tailnet(request)
        return JSONResponse((await dev.mint(await json_body(request)))[1], status_code=201)

    async def revoke(request: Request) -> Response:
        dev.check_version()
        dev.check_tailnet(request)
        return JSONResponse({"ended": await dev.revoke(request.path_params["run"])})

    async def internal_mint(request: Request) -> Response:
        dev.check_version()
        internal(request)
        return JSONResponse((await dev.mint(await json_body(request)))[1], status_code=201)

    async def internal_revoke(request: Request) -> Response:
        dev.check_version()
        internal(request)
        return JSONResponse({"ended": await dev.revoke(request.path_params["run"])})

    return [
        Route("/api/admin/dev/sessions", mint, methods=["POST"]),
        Route("/api/admin/dev/runs/{run}/revoke", revoke, methods=["POST"]),
        Route("/internal/admin/dev/sessions", internal_mint, methods=["POST"]),
        Route("/internal/admin/dev/runs/{run}/revoke", internal_revoke, methods=["POST"]),
    ]
