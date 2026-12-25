"""The hub's one menu on Notify's attendee pages (#1555): the front door, Play, check-in's done
page and privacy draw it, each marking its own entry; signing in and checking in stay one task on a
page, without it (L8). A module switched off leaves it on every page, and Organiser tools shows only
for somebody with a right at the event."""

from __future__ import annotations

import httpx
import pytest
from conftest import Env
from test_checkin import code

HOST = "a.example.test"
PAGES = {"/": "now", "/play": "play", "/privacy": "privacy"}


async def get(env: Env, path: str, user: str | None = None, *rights: str) -> httpx.Response:
    headers = env.rights.sign_in(user, *rights) if user else {}
    async with env.client(HOST) as c:
        return await c.get(path, headers=headers)


async def checked_in(env: Env, user: str = "u_a", *rights: str) -> httpx.Response:
    form = {"p": "arrival", "c": (await code(env))["code"]}
    async with env.client(HOST) as c:
        return await c.post("/check-in", data=form, headers=env.rights.sign_in(user, *rights))


@pytest.mark.parametrize("path", PAGES)
async def test_each_page_s_bell_loads_its_count_which_notify_serves(env: Env, path: str) -> None:
    assert '<script src="/notify/static/bell.js" defer></script>' in (await get(env, path)).text
    async with env.client(HOST) as c:
        served = await c.get("/static/bell.js")
    assert served.status_code == 200 and "lanstage-news-seen" in served.text


@pytest.mark.parametrize(("path", "entry"), PAGES.items())
async def test_each_page_draws_the_menu_marking_its_own_entry(
    env: Env, path: str, entry: str
) -> None:
    text = (await get(env, path)).text
    body = text.split('<body class="lanstage-page lanstage-surface lanstage-surface--hub">')[1]
    assert body.startswith('<header class="lanstage-hubhead">')
    assert f'aria-current="page" data-hub="{entry}"' in text
    # A guest signs in from the menu and comes back to the page.
    back = "/" if path == "/" else f"/notify{path}"
    assert f'href="/admin/sign-in?next={back.replace("/", "%2F")}" data-hub="sign_in"' in text
    # Privacy is under More: no floating tag beside it (PR #1565).
    assert 'data-hub="privacy"' in text
    assert "lanstage-privacy-link" not in text and "lanstage-front--privacy" not in text


async def test_the_check_in_done_page_draws_it_and_the_steps_before_do_not(env: Env) -> None:
    done = await checked_in(env)
    assert done.status_code == 201 and '<header class="lanstage-hubhead">' in done.text
    assert 'data-hub="sign_out"' in done.text and "lanstage-privacy-link" not in done.text
    shown = (await code(env))["code"]
    for user in (None, "u_b"):
        step = await get(env, f"/check-in?p=arrival&c={shown}", user)
        assert step.status_code == 200 and "lanstage-hubhead" not in step.text
        # Without the menu, the step keeps its own way to privacy.
        assert '<a class="lanstage-privacy-link" href="/notify/privacy">' in step.text


@pytest.mark.parametrize(
    ("module", "entry"), [("games", "games"), ("pizza", "food"), ("tournament", "play")]
)
async def test_a_module_switched_off_leaves_the_menu_on_every_page(
    env: Env, module: str, entry: str
) -> None:
    pages = [(await get(env, p)).text for p in PAGES] + [(await checked_in(env)).text]
    assert all(f'data-hub="{entry}"' in p for p in pages)
    env.contexts["ev-a"]["flags"] = {f"{module}.enabled": False}
    pages = [(await get(env, p)).text for p in PAGES] + [(await checked_in(env, "u_c")).text]
    assert all("lanstage-hubhead" in p and f'data-hub="{entry}"' not in p for p in pages)


async def test_organiser_tools_for_a_crew_member_not_a_guest_or_a_member_without_rights(
    env: Env,
) -> None:
    crew = (await get(env, "/play", "u_crew", "agenda.crew.read")).text
    assert 'href="/admin/desk" data-hub="organiser"' in crew
    assert 'data-hub="organiser"' not in (await get(env, "/play")).text
    member = (await get(env, "/play", "u_member")).text
    assert 'data-hub="sign_out"' in member and 'data-hub="organiser"' not in member


async def test_a_front_door_closed_to_the_visitor_draws_no_menu(env: Env) -> None:
    env.contexts["ev-a"]["info_page_mode"] = "sign_in"
    closed = (await get(env, "/")).text
    assert "lanstage-hubhead" not in closed
    assert '<a class="lanstage-privacy-link" href="/notify/privacy">' in closed
    assert "lanstage-hubhead" in (await get(env, "/", "u_a")).text
