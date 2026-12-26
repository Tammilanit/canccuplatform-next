"""`GET /internal/tenants/users/{user_id}` (#879): `UserInternal` from admin's users, where the
Discord id from the sign-in lives until #150 brings users and identities here."""

from __future__ import annotations

import httpx
from conftest import SERVICE_KEY, Env
from lanstage_kit import SERVICE_HEADER, ServiceIdentity

from lanstage_tenants.users import AdminUser, AdminUsers

ORG = "u_01a2269c-4cc0-7f26-b879-2246e171a28a"  # admin's ids: `u_` and a UUID


async def test_a_module_reads_the_users_discord_id_and_privacy_flags(env: Env) -> None:
    env.users.users[ORG] = AdminUser(ORG, "Organiser", "100000000000000001")
    async with env.module("bot") as c:
        r = await c.get(f"/internal/tenants/users/{ORG}")
    assert r.status_code == 200
    # Nobody can set the flags before #150, so they are the contract's defaults; names are
    # public (0034), so no flag hides one.
    assert r.json() == {
        "id": ORG,
        "name": "Organiser",
        "discord_user_id": "100000000000000001",
        "privacy": {"memories_opt_in": False},
        "look": None,
    }


async def test_the_users_own_look_goes_with_them(env: Env) -> None:
    """Each person's look for organiser pages (#1600), as admin keeps it until #150."""
    env.users.users[ORG] = AdminUser(ORG, "Organiser", "100000000000000001", "contrast")
    async with env.module("bot") as c:
        r = await c.get(f"/internal/tenants/users/{ORG}")
    assert r.json()["look"] == "contrast"


async def test_an_unknown_or_malformed_user_is_404(env: Env) -> None:
    async with env.module("notify") as c:
        unknown = await c.get("/internal/tenants/users/u_nobody")
        malformed = await c.get("/internal/tenants/users/nobody")
    assert (unknown.status_code, unknown.json()["error"]["code"]) == (404, "not_found")
    assert (malformed.status_code, malformed.json()["error"]["code"]) == (404, "not_found")


async def test_admin_down_is_503_never_a_guess(env: Env) -> None:
    env.users.down = True
    async with env.module("bot") as c:
        r = await c.get(f"/internal/tenants/users/{ORG}")
    assert (r.status_code, r.json()["error"]["code"]) == (503, "unavailable")


async def test_an_unsigned_caller_is_refused(env: Env) -> None:
    env.users.users[ORG] = AdminUser(ORG, "Organiser", "100000000000000001")
    async with env.client("tenants:8080") as c:
        r = await c.get(f"/internal/tenants/users/{ORG}")
    assert (r.status_code, r.json()["error"]["code"]) == (401, "service_unauthenticated")


def admin(answers: dict[str, httpx.Response], seen: list[httpx.Request]) -> httpx.AsyncClient:
    def handle(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return answers.get(request.url.path, httpx.Response(404, json={"error": {}}))

    return httpx.AsyncClient(transport=httpx.MockTransport(handle))


async def test_the_admin_client_asks_admins_internal_read_as_the_tenants_module() -> None:
    seen: list[httpx.Request] = []
    body = {"id": ORG, "name": "Organiser", "discord_user_id": "100000000000000001"}
    http = admin({f"/internal/admin/users/{ORG}": httpx.Response(200, json=body)}, seen)
    users = AdminUsers("http://admin:8080/", ServiceIdentity("tenants", SERVICE_KEY), http=http)
    assert await users.get(ORG) == AdminUser(ORG, "Organiser", "100000000000000001")
    assert await users.get("u_nobody") is None
    # Admin's answer names the look; one this module does not know counts as none.
    for given, seen_look in (("light", "light"), ("sepia", None)):
        answer = httpx.Response(200, json={**body, "look": given})
        users = AdminUsers(
            "http://admin:8080/",
            ServiceIdentity("tenants", SERVICE_KEY),
            http=admin({f"/internal/admin/users/{ORG}": answer}, []),
        )
        assert (await users.get(ORG)) == AdminUser(
            ORG, "Organiser", body["discord_user_id"], seen_look
        )
    assert str(seen[0].url) == f"http://admin:8080/internal/admin/users/{ORG}"
    # Admin verifies it as the tenants module's call.
    admin_identity = ServiceIdentity("admin", SERVICE_KEY)
    assert admin_identity.verify(seen[0].headers[SERVICE_HEADER]) == "tenants"


async def test_the_admin_client_raises_on_an_error_or_a_bad_answer() -> None:
    identity = ServiceIdentity("tenants", SERVICE_KEY)
    for answer in (
        httpx.Response(500, json={}),
        httpx.Response(200, json={"id": ORG, "name": "Organiser", "discord_user_id": "not-an-id"}),
        # Not JSON, and JSON that is not an object: still no answer, so the route says 503 (#1343).
        httpx.Response(200, content=b"<html>proxy error</html>"),
        httpx.Response(200, json=[ORG]),
    ):
        http = admin({f"/internal/admin/users/{ORG}": answer}, [])
        users = AdminUsers("http://admin:8080", identity, http=http)
        try:
            await users.get(ORG)
        except httpx.HTTPError:
            continue
        raise AssertionError(f"{answer.status_code} was taken as an answer")
