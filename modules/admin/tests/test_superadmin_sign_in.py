"""Superadmin sign-in on the superadmin hostname (#1301; contracts/admin.md, Session and rights):
Discord straight on that hostname, over the tailnet only; a session bound to the platform, which
says `superadmin` only for a superadmin whose Discord identity has two-factor; and the leak tests
both ways."""

from __future__ import annotations

from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from conftest import PUBLIC, SUPERADMIN_HOST, TAILNET_IP, World, owner_and_member
from lanstage_kit import NotSignedIn, tenant_scope

from lanstage_admin.auth import digest
from lanstage_admin.discord import Discord

SUPER = f"https://{SUPERADMIN_HOST}"
ON_TAILNET = {"x-forwarded-for": TAILNET_IP}
# A browser reaches admin only through Caddy, which always writes the client's address.
FROM_BROWSER = {"x-forwarded-for": "203.0.113.9"}


def on_super(world: World, session: str | None = None, ip: str = TAILNET_IP) -> httpx.AsyncClient:
    """A browser on the superadmin hostname, through Caddy, from `ip`."""
    cookies = {"lanstage_session": session} if session else {}
    return httpx.AsyncClient(
        transport=world.client._transport,
        base_url=SUPER,
        cookies=cookies,
        headers={"x-forwarded-for": ip},
    )


async def platform_sign_in(
    world: World, browser: httpx.AsyncClient, discord_id: str, *, mfa: bool = True
) -> httpx.Response:
    """The round trip on the superadmin hostname; returns the callback's answer."""
    start = await browser.post("/admin/sign-in", data={})
    assert start.status_code == 303, start.text
    location = urlsplit(start.headers["location"])
    query = parse_qs(location.query)
    assert query["redirect_uri"] == [f"{SUPER}/admin/sign-in/callback"]
    code = f"code-sa-{discord_id}"
    world.discord.users[code] = {
        "id": discord_id,
        "username": "olli",
        "global_name": "Olli",
        "mfa_enabled": mfa,
    }
    world.discord.challenges[code] = query["code_challenge"][0]
    return await browser.get(
        "/admin/sign-in/callback", params={"code": code, "state": query["state"][0]}
    )


async def superadmin_session(world: World) -> str:
    world.superadmins.flagged.add("9001")
    async with on_super(world) as browser:
        answer = await platform_sign_in(world, browser, "9001")
        assert answer.status_code == 303, answer.text
        return str(browser.cookies["lanstage_session"])


async def test_a_superadmin_signs_in_on_the_superadmin_hostname(world: World) -> None:
    world.superadmins.flagged.add("9001")
    async with on_super(world) as browser:
        answer = await platform_sign_in(world, browser, "9001")
        # Straight on to Stack health, the platform's first page (#1589).
        assert (answer.status_code, answer.headers["location"]) == (303, "/admin/stack")
        cookie = answer.headers["set-cookie"]
        assert "lanstage_session=" in cookie and "Secure" in cookie and "HttpOnly" in cookie
        session = str(browser.cookies["lanstage_session"])
        mine = await browser.get("/api/admin/session")
        assert mine.status_code == 200
        assert (mine.json()["superadmin"], mine.json()["rights"]) == (True, [])
        again = await browser.get("/admin/sign-in")
        assert (again.status_code, again.headers["location"]) == (303, "/admin/stack")
        stack = await browser.get("/admin/stack")
        assert stack.status_code == 200 and 'action="/admin/sign-out"' in stack.text
    (user_id, discord_id, name, mfa) = world.superadmins.recorded[0]
    assert (discord_id, name, mfa) == ("9001", "Olli", True)
    # Another module asks admin on its internal address, as the kit does.
    kit = await world.internal.get(
        "/api/admin/session", headers={"cookie": f"lanstage_session={session}"}
    )
    assert kit.json()["user"]["id"] == user_id and kit.json()["superadmin"] is True
    assert (await world.checker.require_superadmin(f"lanstage_session={session}")).superadmin


async def test_without_discord_two_factor_there_is_no_session(world: World) -> None:
    world.superadmins.flagged.add("9001")
    async with on_super(world) as browser:
        answer = await platform_sign_in(world, browser, "9001", mfa=False)
        assert answer.status_code == 403
        assert "two-factor" in answer.text
        assert "lanstage_session" not in browser.cookies
    assert world.superadmins.recorded[0][3] is False
    assert world.store.sessions == {}
    assert world.store.users == {}  # refused: no row in admin either (#1589)


async def test_someone_who_is_no_superadmin_gets_no_session(world: World) -> None:
    async with on_super(world) as browser:
        answer = await platform_sign_in(world, browser, "2002")
        assert answer.status_code == 403
        assert "not a superadmin" in answer.text
        assert "lanstage_session" not in browser.cookies
    assert world.store.sessions == {}
    # Anyone on the tailnet may try: a refusal leaves no user in admin (#1589).
    assert world.store.users == {}


async def test_a_removed_person_who_is_refused_stays_removed(world: World) -> None:
    aino = await world.store.upsert_user("2002", "Aino", world.clock[0])
    await world.store.remove_user(aino.id, world.clock[0])
    async with on_super(world) as browser:
        assert (await platform_sign_in(world, browser, "2002")).status_code == 403
    assert aino.id in world.store.removed
    assert all(person.user.id != aino.id for person in await world.store.people())
    # Tenants was asked under the id admin already has, so its row (if any) names them.
    assert world.superadmins.recorded[0][:2] == (aino.id, "2002")


async def test_a_new_superadmin_keeps_the_id_the_tenants_module_was_asked_with(
    world: World,
) -> None:
    session = await superadmin_session(world)
    asked = world.superadmins.recorded[0][0]
    (user,) = world.store.users.values()
    assert user.id == asked and user.discord_id == "9001"
    kit = await world.internal.get(
        "/api/admin/session", headers={"cookie": f"lanstage_session={session}"}
    )
    assert kit.json()["user"]["id"] == asked


async def test_sign_in_waits_when_the_tenants_module_does_not_answer(world: World) -> None:
    world.superadmins.flagged.add("9001")
    world.superadmins.down = True
    async with on_super(world) as browser:
        answer = await platform_sign_in(world, browser, "9001")
        assert answer.status_code == 503
        assert "lanstage_session" not in browser.cookies


async def test_the_superadmin_hostname_answers_only_the_tailnet(world: World) -> None:
    for ip in ("203.0.113.9", "10.0.0.5"):
        async with on_super(world, ip=ip) as browser:
            for answer in (
                await browser.get("/admin/sign-in"),
                await browser.post("/admin/sign-in", data={}),
                await browser.get("/admin/sign-in/callback", params={"code": "c", "state": "s"}),
                await browser.get("/api/admin/session"),
            ):
                assert answer.status_code == 403
                assert answer.json()["error"]["code"] == "not_on_tailnet"
    # Two addresses in the header are not Caddy's one: no address at all.
    async with on_super(world, ip=f"{TAILNET_IP}, 203.0.113.9") as browser:
        assert (await browser.get("/admin/sign-in")).status_code == 403


async def test_only_the_sign_in_answers_on_the_superadmin_hostname(world: World) -> None:
    session = await superadmin_session(world)
    async with on_super(world, session) as browser:
        page = await browser.get("/admin/sign-in")
        assert (page.status_code, page.headers["location"]) == (303, "/admin/stack")
        home = await browser.get("/admin/")
        assert (home.status_code, home.headers["location"]) == (303, "/admin/sign-in")
        for path in ("/admin/people", "/admin/first-run", "/admin/settings", "/admin/health-view"):
            assert (await browser.get(path)).status_code == 404, path
        assert (await browser.get("/api/admin/settings/admin")).status_code == 404
        signed_out = await browser.post("/admin/sign-out", headers={"origin": SUPER})
        assert signed_out.status_code == 303
    assert world.store.sessions == {}


async def test_the_sign_in_card_on_the_superadmin_hostname(world: World) -> None:
    async with on_super(world) as browser:
        page = await browser.get("/admin/sign-in")
    assert page.status_code == 200
    assert "Platform" in page.text and "Superadmin sign-in" in page.text
    assert "Continue with Discord" in page.text and "two-factor" in page.text
    assert "first-run" not in page.text
    # The platform's poster names what the hostname is for, not the event's crew (#1589).
    assert "Platform administration" in page.text
    assert "Organisers and crew" not in page.text


async def test_a_platform_session_is_refused_on_a_tenant_hostname(
    world: World,
) -> None:
    session = await superadmin_session(world)
    tenant_browser = world.browser(session)
    tenant_browser.headers.update(FROM_BROWSER)
    async with tenant_browser:
        assert (await tenant_browser.get("/api/admin/session")).status_code == 401
        page = await tenant_browser.get("/admin/sign-in")
        assert "You were signed out" in page.text
        settings = await tenant_browser.get("/api/admin/settings/admin")
        assert settings.status_code == 401
    # Every module's kit, in the tenant's scope.
    with tenant_scope("demo"), pytest.raises(NotSignedIn):
        await world.checker.session(f"lanstage_session={session}")
    # Still the superadmin's on its own hostname: refusing it elsewhere does not end it.
    async with on_super(world, session) as browser:
        assert (await browser.get("/api/admin/session")).json()["superadmin"] is True


async def test_a_tenant_session_is_refused_on_the_superadmin_hostname(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    world.superadmins.flagged.add("1001")  # the owner's Discord id, a superadmin too
    async with on_super(world, owner) as browser:
        assert (await browser.get("/api/admin/session")).status_code == 401
        page = await browser.get("/admin/sign-in")
        assert "Continue with Discord" in page.text or "signed out" in page.text
    kit = await world.internal.get(
        "/api/admin/session", headers={"cookie": f"lanstage_session={owner}"}
    )
    assert kit.json()["superadmin"] is False
    # Still the owner's on the event's hostname.
    async with world.browser(owner) as browser:
        browser.headers.update(FROM_BROWSER)
        assert (await browser.get("/api/admin/session")).json()["superadmin"] is False


async def test_a_removed_superadmin_is_signed_out_of_the_platform(world: World) -> None:
    session = await superadmin_session(world)
    user_id = world.superadmins.recorded[0][0]
    world.superadmins.remove(user_id)
    kit = await world.internal.get(
        "/api/admin/session", headers={"cookie": f"lanstage_session={session}"}
    )
    assert kit.status_code == 401
    assert world.store.sessions == {}


async def test_an_identity_without_two_factor_is_never_superadmin(world: World) -> None:
    # A platform session whose sign-in reported no two-factor (sign-in refuses one; this checks
    # the answer does not lean on that alone).
    user = await world.store.upsert_user("9001", "Olli", world.clock[0])
    world.superadmins.flagged.add("9001")
    await world.superadmins.record(user.id, "9001", "Olli", True)
    await world.store.create_session(
        digest("s-nomfa"),
        user.id,
        world.clock[0],
        world.clock[0].replace(hour=23),
        platform=True,
        mfa_enabled=False,
    )
    kit = await world.internal.get(
        "/api/admin/session", headers={"cookie": "lanstage_session=s-nomfa"}
    )
    assert kit.status_code == 401


async def test_a_session_lookup_waits_when_the_tenants_module_does_not_answer(
    world: World,
) -> None:
    session = await superadmin_session(world)
    world.superadmins.down = True
    kit = await world.internal.get(
        "/api/admin/session", headers={"cookie": f"lanstage_session={session}"}
    )
    assert kit.status_code == 503
    assert world.store.sessions != {}


async def test_discord_reports_two_factor_only_as_a_literal_true() -> None:
    answers = iter([True, "true", None])

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/token"):
            return httpx.Response(200, json={"access_token": "a"})
        body: dict[str, object] = {"id": "1", "username": "u", "mfa_enabled": next(answers)}
        return httpx.Response(200, json=body)

    discord = Discord("c", "s", PUBLIC, httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    seen = [(await discord.user_for_code("x", "v")).mfa_enabled for _ in range(3)]
    assert seen == [True, False, False]
