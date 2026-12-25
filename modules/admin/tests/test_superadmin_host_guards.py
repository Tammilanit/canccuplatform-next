"""The superadmin hostname's sign-in keeps `next` only for a page it serves, and admin's origin
check takes only the origin of the hostname a form post came to (#1450; contracts/admin.md,
Session and rights)."""

from __future__ import annotations

from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from conftest import PUBLIC, SUPERADMIN_HOST, World
from starlette.applications import Starlette
from starlette.requests import Request
from starlette.responses import Response
from starlette.routing import Route
from test_superadmin_sign_in import SUPER, on_super, platform_sign_in, superadmin_session

from lanstage_admin.auth_routes import FLOW_COOKIE, OriginCheck
from lanstage_admin.platform_sign_in import serves_return_path


@pytest.mark.parametrize(
    ("back", "served"),
    [
        ("/admin/stack", True),
        ("/admin/stack?part=bot#top", True),
        ("/admin/stack/live", True),
        ("/admin/fixes", True),
        ("/admin/fixes/f_1", True),
        ("/admin/sign-in", True),
        ("/admin/people", False),
        ("/admin/settings/admin", False),
        ("/admin/", False),
        ("/admin", False),
        ("/admin/stackx", False),
        ("/stack", False),  # not admin's page: Caddy strips /admin only from admin's paths
        ("/screen/studio", False),
        # A dot segment the browser resolves elsewhere (#1470), however it is written.
        ("/admin/stack/../people", False),
        ("/admin/fixes/%2e%2e/settings/admin", False),
        ("/admin/fixes/.%2E/people", False),
        ("/admin/stack/./live", False),
        ("/admin/stack/%2e", False),
        ("/admin/stack/..", False),
        ("/admin/fixes/f_1?back=../people", True),  # the query is no path
        ("/admin/fixes/f.1", True),
    ],
)
def test_the_return_paths_the_superadmin_hostname_serves(back: str, served: bool) -> None:
    assert serves_return_path(back) is served


async def test_a_signed_in_superadmin_goes_on_only_to_a_page_the_hostname_serves(
    world: World,
) -> None:
    session = await superadmin_session(world)
    async with on_super(world, session) as browser:
        on = await browser.get("/admin/sign-in", params={"next": "/admin/stack"})
        assert (on.status_code, on.headers["location"]) == (303, "/admin/stack")
        # A next the hostname does not serve is dropped: on to Stack health (#1589).
        dropped = await browser.get("/admin/sign-in", params={"next": "/admin/people"})
        assert (dropped.status_code, dropped.headers["location"]) == (303, "/admin/stack")


async def test_the_round_trip_on_the_superadmin_hostname_keeps_only_a_served_next(
    world: World,
) -> None:
    world.superadmins.flagged.add("9001")
    async with on_super(world) as browser:
        card = await browser.get("/admin/sign-in", params={"next": "/admin/people"})
        assert "/admin/people" not in card.text
        browser.post = _with_next(browser, "/admin/people")  # type: ignore[method-assign]
        answer = await platform_sign_in(world, browser, "9001")
        assert (answer.status_code, answer.headers["location"]) == (303, "/admin/stack")
    async with on_super(world) as browser:
        browser.post = _with_next(browser, "/admin/fixes")  # type: ignore[method-assign]
        answer = await platform_sign_in(world, browser, "9001")
        assert (answer.status_code, answer.headers["location"]) == (303, "/admin/fixes")


async def _stored_flow(world: World, back: str) -> tuple[str, str]:
    """A flow on the superadmin hostname that kept `back` as it is, past the start form's own
    check, so the callback's re-check is what stands between it and the browser: (state, nonce)."""
    url, nonce = await world.auth.start(None, back, platform=True)
    query = parse_qs(urlsplit(url).query)
    code = "code-sa-9001"
    world.discord.users[code] = {
        "id": "9001",
        "username": "olli",
        "global_name": "Olli",
        "mfa_enabled": True,
    }
    world.discord.challenges[code] = query["code_challenge"][0]
    return query["state"][0], nonce


@pytest.mark.parametrize(
    ("back", "to"), [("/admin/people", "/admin/stack"), ("/admin/fixes", "/admin/fixes")]
)
async def test_the_callback_checks_a_stored_next_again(world: World, back: str, to: str) -> None:
    world.superadmins.flagged.add("9001")
    state, nonce = await _stored_flow(world, back)
    async with on_super(world) as browser:
        answer = await browser.get(
            "/admin/sign-in/callback",
            params={"code": "code-sa-9001", "state": state},
            headers={"cookie": f"{FLOW_COOKIE}={nonce}"},
        )
    assert (answer.status_code, answer.headers["location"]) == (303, to)


async def test_a_cancelled_flow_checks_its_stored_next_again(world: World) -> None:
    state, nonce = await _stored_flow(world, "/admin/people")
    async with on_super(world) as browser:
        answer = await browser.get(
            "/admin/sign-in/callback",
            params={"error": "access_denied", "state": state},
            headers={"cookie": f"{FLOW_COOKIE}={nonce}"},
        )
    assert answer.status_code == 400 and "location" not in answer.headers
    state, nonce = await _stored_flow(world, "/admin/stack")
    async with on_super(world) as browser:
        answer = await browser.get(
            "/admin/sign-in/callback",
            params={"error": "access_denied", "state": state},
            headers={"cookie": f"{FLOW_COOKIE}={nonce}"},
        )
    assert (answer.status_code, answer.headers["location"]) == (
        303,
        "/admin/stack?signin=cancelled",
    )


def _with_next(browser: httpx.AsyncClient, back: str):  # type: ignore[no-untyped-def]
    """The start form as the card posts it, with its hidden `next` (a crafted one here)."""
    post = browser.post

    async def start(url: str, data: dict[str, str]) -> httpx.Response:
        return await post(url, data={**data, "next": back})

    return start


async def test_a_crew_sign_in_on_the_event_hostname_keeps_any_next(world: World) -> None:
    answer = await world.sign_in("1001", "Ann", data={"next": "/admin/people"})
    assert (answer.status_code, answer.headers["location"]) == (303, "/admin/people")


def _origin_app(origin: str | None) -> httpx.AsyncClient:
    async def ok(request: Request) -> Response:
        return Response("ok")

    app = OriginCheck(
        Starlette(routes=[Route("/sign-out", ok, methods=["POST"])]),
        origin,
        SUPER,
    )
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=PUBLIC)


EVENT = "admin.example.test"


@pytest.mark.parametrize("public", [PUBLIC, None])
@pytest.mark.parametrize(
    ("host", "origin", "allowed"),
    [
        (SUPERADMIN_HOST, SUPER, True),
        (SUPERADMIN_HOST, f"http://{SUPERADMIN_HOST}", False),
        (SUPERADMIN_HOST, PUBLIC, False),
        (SUPERADMIN_HOST, "https://elsewhere.example.test", False),
        (EVENT, PUBLIC, True),
        (EVENT, SUPER, False),
        (EVENT, "https://elsewhere.example.test", False),
    ],
)
async def test_a_form_post_is_taken_only_from_the_origin_of_its_hostname(
    public: str | None, host: str, origin: str, allowed: bool
) -> None:
    async with _origin_app(public) as client:
        answer = await client.post("/sign-out", headers={"host": host, "origin": origin})
    if allowed:
        assert answer.status_code == 200
    else:
        assert answer.status_code == 403
        assert answer.json()["error"]["code"] == "bad_origin"


async def test_without_a_public_url_the_event_hostname_takes_its_own_origin() -> None:
    async with _origin_app(None) as client:
        for origin in (f"http://{EVENT}", f"https://{EVENT}"):
            answer = await client.post("/sign-out", headers={"host": EVENT, "origin": origin})
            assert answer.status_code == 200, origin
        answer = await client.post(
            "/sign-out", headers={"host": EVENT, "origin": "http://other.example.test"}
        )
        assert answer.status_code == 403


async def test_a_post_without_origin_and_the_api_are_left_to_the_kit() -> None:
    async with _origin_app(None) as client:
        assert (
            await client.post("/sign-out", headers={"host": SUPERADMIN_HOST})
        ).status_code == 200
        api = await client.post(
            "/api/admin/session/sign-out", headers={"host": SUPERADMIN_HOST, "origin": PUBLIC}
        )
        assert api.status_code != 403
