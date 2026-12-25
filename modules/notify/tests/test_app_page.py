"""The app on the phone (#1559; U5 A, E3 A, D19 A, E1 A, E14 A, U12 A of the App track's plan):
Get the app under More, with the iPhone's steps; the offer on Now; which pages the worker may keep
for offline use; what a closed or ended event says about alerts; and the guest's part of Privacy.
What the browser can do decides what shows (app.js, privacy.js): the server draws every state."""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Literal

import httpx
import pytest
from conftest import Env
from topics import schedule

OFFLINE = "x-lanstage-offline"


async def get(env: Env, path: str, headers: dict[str, str] | None = None) -> httpx.Response:
    async with env.client() as c:
        return await c.get(path, headers=headers or {})


async def test_get_the_app_draws_each_way_with_the_menu(env: Env) -> None:
    r = await get(env, "/app")
    assert r.status_code == 200
    html = r.text
    assert 'aria-current="page" data-hub="app"' in html
    assert '<link rel="manifest" href="/theming/manifest.webmanifest">' in html
    for way in ("prompt", "ios", "installed", "insecure", "other"):
        assert f'data-app="{way}"' in html, way
    # Without its script a browser shows the way that needs none: its own menu.
    assert re.search(r'<section class="lanstage-app__way" data-app="other">', html)
    assert re.search(r'<section class="lanstage-app__way" data-app="ios" hidden>', html)
    assert '<script src="/notify/static/app.js" defer></script>' in html
    # The iPhone's steps name the event, as its home screen will (ios-390).
    assert "Tap Share at the bottom of Safari" in html
    assert "Choose Add to Home Screen" in html
    assert "Open Demo Event from your home screen" in html
    assert "<h1" in html and "Get the app" in html
    assert "Tap Turn on alerts" not in html


async def test_an_iphone_that_asks_for_alerts_gets_the_four_steps(env: Env) -> None:
    html = (await get(env, "/app?for=alerts")).text
    assert "Alerts on an iPhone" in html
    assert "An iPhone shows alerts only from an app on the home screen." in html
    steps = re.findall(r'<li class="lanstage-app__step">', html)
    assert len(steps) == 4
    assert "Tap Turn on alerts" in html


async def test_get_the_app_follows_the_info_page_mode(env: Env) -> None:
    env.contexts["ev-a"]["info_page_mode"] = "sign_in"
    r = await get(env, "/app")
    assert r.status_code == 200
    assert "lanstage-hubbar" not in r.text and 'data-app="ios"' not in r.text
    assert "For members" in r.text


async def test_get_the_app_is_not_there_while_notifications_is_off(env: Env) -> None:
    env.contexts["ev-a"]["flags"]["notify.enabled"] = False
    r = await get(env, "/app")
    assert 'data-app="ios"' not in r.text
    assert "Notifications are not on at this event" in r.text


async def test_now_draws_the_offer_hidden_for_app_js(env: Env) -> None:
    html = (await get(env, "/")).text
    offer = re.search(
        r'<section class="[^"]*lanstage-appoffer[^"]*"[^>]*>.*?</section>', html, re.S
    )
    assert offer is not None
    assert "data-app-offer" in offer.group(0) and " hidden" in offer.group(0)
    assert 'href="/notify/app"' in offer.group(0) and "data-app-later" in offer.group(0)
    assert "Get the Demo Event app" in offer.group(0)
    assert '<script src="/notify/static/app.js" defer></script>' in html


async def test_now_has_no_offer_while_notifications_is_off(env: Env) -> None:
    env.contexts["ev-a"]["flags"]["notify.enabled"] = False
    assert "data-app-offer" not in (await get(env, "/")).text


@pytest.mark.parametrize("path", ["/", "/schedule", "/news"])
async def test_the_three_pages_may_be_kept_for_offline_use(env: Env, path: str) -> None:
    r = await get(env, path)
    assert r.status_code == 200
    assert r.headers.get(OFFLINE) == "keep", path


@pytest.mark.parametrize("path", ["/", "/schedule", "/news"])
async def test_a_page_closed_to_the_visitor_is_never_kept(env: Env, path: str) -> None:
    # The worker drops what it kept on such an answer, so the app says so offline too (E14 A).
    env.contexts["ev-a"]["info_page_mode"] = "sign_in"
    r = await get(env, path)
    assert OFFLINE not in r.headers, path


async def test_other_pages_are_not_kept(env: Env) -> None:
    for path in ("/app", "/privacy", "/play"):
        assert OFFLINE not in (await get(env, path)).headers, path


@pytest.mark.parametrize(
    ("mode", "words"),
    [
        ("sign_in", "Alerts you turned on here are paused until it opens again."),
        ("venue_only", "Alerts you turned on here still arrive."),
    ],
)
async def test_a_closed_event_says_what_happens_to_alerts(
    env: Env, mode: Literal["sign_in", "venue_only"], words: str
) -> None:
    env.contexts["ev-a"]["info_page_mode"] = mode
    assert words in (await get(env, "/")).text


async def test_an_ended_event_says_its_alerts_stopped(env: Env) -> None:
    env.contexts["ev-a"]["status"] = "archived"
    assert "Its alerts have stopped." in (await get(env, "/")).text


async def test_privacy_has_this_browser_s_part_for_privacy_js(env: Env) -> None:
    html = (await get(env, "/privacy")).text
    part = re.search(
        r'<section class="[^"]*lanstage-browserdata" id="browser".*?</section>', html, re.S
    )
    assert part is not None
    assert "What this browser has given us" in part.group(0)
    assert "data-browser-delete" in part.group(0)
    assert '<script src="/notify/static/privacy.js" defer></script>' in html


async def test_privacy_js_s_calls_delete_a_guest_s_subscription_at_the_event(env: Env) -> None:
    # The calls privacy.js makes with the token this browser keeps (U12 A): read, then delete.
    await env.register(schedule())
    guest = (await env.subscribe("g1")).json()
    url = f"/api/notify/subscriptions/{guest['id']}"
    auth = {"authorization": f"Bearer {guest['subscription_token']}"}
    async with env.client() as c:
        read = await c.get(url, headers=auth)
        assert read.status_code == 200 and read.json()["preferences"]["schedule"]["event"] is True
        assert (await c.delete(url, headers=auth)).status_code == 204
    async with env.db.tenant("ev-a") as conn:
        left = await conn.fetchval(
            "SELECT count(*) FROM notify_subscriptions WHERE id = $1", guest["id"]
        )
    assert left == 0


async def test_the_bell_page_links_this_browser_s_privacy(env: Env) -> None:
    assert 'href="/notify/privacy#browser"' in (await get(env, "/news")).text


FIXTURES = Path(__file__).resolve().parent / "fixtures"
"""Get the app and Privacy's part as drawn here, which theming's app-themes.browser.test.ts lays
out in each demo theme: rewrite them with LANSTAGE_WRITE_FIXTURES=1 when the views change."""


@pytest.mark.parametrize(
    ("name", "path", "pattern"),
    [
        ("app-page.html", "/app?for=alerts", r'<main class="lanstage-app">.*</main>'),
        ("app-offer.html", "/", r'<section class="[^"]*lanstage-appoffer.*?</section>'),
        (
            "privacy-browser.html",
            "/privacy",
            r'<section class="[^"]*lanstage-browserdata".*?</section>',
        ),
    ],
)
async def test_the_fixtures_are_the_pages_as_drawn(
    env: Env, name: str, path: str, pattern: str
) -> None:
    found = re.search(pattern, (await get(env, path)).text, re.S)
    assert found is not None
    drawn = found.group(0) + "\n"
    if os.environ.get("LANSTAGE_WRITE_FIXTURES") == "1":
        (FIXTURES / name).write_text(drawn, encoding="utf-8")
    assert (FIXTURES / name).read_text(encoding="utf-8") == drawn
