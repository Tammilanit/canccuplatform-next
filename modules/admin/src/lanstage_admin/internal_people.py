"""Admin's internal paths about people (contracts/admin.md, Settings).

Who holds a role at an event, for notify's crew test only (#782 part C, plan Q7, D16): "Send a
test to the crew" reaches organisers and crew, never every attendee, and only admin knows who
holds a role. The answer is user ids, never names. Admin's roles are one list today (admin_roles
has no tenant); notify sends only to these users' subscriptions at the event it tests, so another
event's crew gets nothing.

A user's name and Discord id, for the tenants module only (#879): users live here until #150
moves them to the tenants module, which serves them to every other module under its own contract
(`GET /internal/tenants/users/{user_id}`), so no other module learns this path."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from typing import Any

from lanstage_kit import KitError, ServiceForbidden, TenantResolver, is_tenant_id, tenant_scope
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .acting import acting_routes
from .auth import Auth
from .auth_db import User

Users = Callable[[], Awaitable[list[tuple[Any, str | None]]]]
UserById = Callable[[str], Awaitable[User | None]]


def people_route(users: Users) -> Route:
    async def with_role(request: Request) -> Response:
        # The middleware verified the caller's signature; only notify may ask.
        if request.state.service != "notify":
            raise ServiceForbidden(f"module {request.state.service} may not list role holders")
        tenant = request.query_params.get("tenant_id", "")
        if not is_tenant_id(tenant):
            raise KitError("tenant_id: a tenant id", status=400, code="invalid_request")
        with tenant_scope(tenant):
            ids = sorted(user.id for user, role in await users() if role)
        return JSONResponse({"user_ids": ids})

    return Route("/internal/admin/people/with-role", with_role, methods=["GET"])


def user_routes(
    user_by_id: UserById, by_discord: UserById, look_of: Callable[[str], Awaitable[str | None]]
) -> list[Route]:
    def only_tenants(request: Request) -> None:
        if request.state.service != "tenants":
            raise ServiceForbidden(f"module {request.state.service} may not read users")

    async def answer(found: User | None) -> Response:
        if found is None:
            raise KitError("no such user", status=404, code="not_found")
        # The person's look (#1600) goes with them to the tenants module's UserInternal.
        look = await look_of(found.id)
        return JSONResponse(
            {"id": found.id, "name": found.name, "discord_user_id": found.discord_id, "look": look}
        )

    async def user(request: Request) -> Response:
        only_tenants(request)
        return await answer(await user_by_id(request.path_params["user_id"]))

    async def discord(request: Request) -> Response:
        # Additive (#1733): the tenants module's read by Discord account, for the bot's Finals
        # messages. Anyone who ever signed in, removed people too, like the read by id.
        only_tenants(request)
        return await answer(await by_discord(request.path_params["discord_user_id"]))

    return [
        Route("/internal/admin/users/by-discord/{discord_user_id}", discord, methods=["GET"]),
        Route("/internal/admin/users/{user_id}", user, methods=["GET"]),
    ]


def internal_routes(auth: Auth, resolver: TenantResolver) -> list[Route]:
    """Admin's internal paths about people: the role holders, a user, and the acting tokens when
    this stack mints them."""
    acting = [] if auth.acting is None else acting_routes(auth.acting, resolver)
    users = user_routes(auth.user, auth.store.user_by_discord, auth.looks.get)
    return [people_route(auth.users), *users, *acting]
