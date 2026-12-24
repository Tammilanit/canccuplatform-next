"""The states of the event's base address `/` that Now keeps from the front door (#750, #1557):
the info-page mode and a draft keep a guest out under the poster, without the menu; a draft shows
its members Now with a Draft notice; an archived event says it has ended and keeps the menu; a
hostname no event claims and a tenants module that does not answer get a page, never JSON. Now's
own boxes are test_now.py's."""

from __future__ import annotations

import html
from datetime import timedelta

import httpx
from conftest import DOWN_HOST, NOW, Env

HOST = "a.example.test"
NOW_ITEM = {
    "title": "Opening show",
    "location": "Main stage",
    "starts_at": (NOW - timedelta(minutes=30)).isoformat(),
    "ends_at": (NOW + timedelta(minutes=45)).isoformat(),
    "delay_minutes": 0,
}
URGENT = {"level": "urgent", "title": "Semis in 15 min"}


async def front(env: Env, user: str | None = None, host: str = HOST) -> httpx.Response:
    headers = env.rights.sign_in(user) if user else {}
    async with env.client(host) as c:
        return await c.get("/", headers=headers)


def text_of(r: httpx.Response) -> str:
    return html.unescape(r.text)


async def test_it_is_now_with_the_menu_unframed(env: Env) -> None:
    env.hub.now = {"current": [NOW_ITEM], "next": []}
    r = await front(env)
    text = text_of(r)
    assert r.status_code == 200 and "Opening show" in text
    assert 'aria-current="page" data-hub="now"' in text
    # Privacy is in the menu's More, not a tag floating over the page (PR #1565).
    assert 'href="/notify/privacy" data-hub="privacy"' in text
    assert "lanstage-privacy-link" not in text and "lanstage-poster" not in text
    assert "frame-ancestors 'none'" in r.headers["content-security-policy"]


async def test_venue_only_shows_a_guest_away_from_the_venue_only_where_to_open_it(
    env: Env,
) -> None:
    env.contexts["ev-a"]["info_page_mode"] = "venue_only"
    env.contexts["ev-a"]["venue"] = {"id": "v", "name": "Hall", "addresses": ["10.9.0.0/16"]}
    env.hub.now = {"current": [NOW_ITEM], "next": []}
    env.hub.live = [URGENT]
    r = await front(env)
    text = text_of(r)
    assert "Open at the venue" in text and "venue's Wi-Fi" in text
    assert "Opening show" not in text and "Semis in 15 min" not in text
    assert "Crew & organisers" in text and 'data-hub="now"' not in text
    assert env.hub.asked_now == [] and env.hub.asked_live == []
    assert r.headers["cache-control"] == "no-store"
    # The test client is 198.51.100.7: at the venue, the page opens.
    env.contexts["ev-a"]["venue"] = {"id": "v", "name": "Hall", "addresses": ["198.51.100.0/24"]}
    assert "Opening show" in text_of(await front(env))
    assert env.hub.now_ips == ["198.51.100.7"]


async def test_venue_only_gives_a_member_at_the_venue_the_wifi(env: Env) -> None:
    # Tenants judges the venue info by the visitor's address, not Notify's own.
    env.contexts["ev-a"]["info_page_mode"] = "venue_only"
    env.contexts["ev-a"]["venue"] = {"id": "v", "name": "Hall", "addresses": ["198.51.100.0/24"]}
    env.hub.wifi = [{"ssid": "demo-guest", "password": "pw-123", "visibility": "attendees"}]
    env.hub.wifi_for = {"198.51.100.7"}
    text = text_of(await front(env, "u_a"))
    assert "demo-guest" in text and "pw-123" in text


async def test_sign_in_mode_keeps_the_page_for_people_signed_in(env: Env) -> None:
    env.contexts["ev-a"]["info_page_mode"] = "sign_in"
    env.hub.now = {"current": [NOW_ITEM], "next": []}
    text = text_of(await front(env))
    assert "For members" in text and "Opening show" not in text
    signed_in = text_of(await front(env, "u_a"))
    assert "Opening show" in signed_in and 'data-hub="now"' in signed_in


async def test_a_draft_shows_guests_only_that_it_is_not_open_yet(env: Env) -> None:
    env.contexts["ev-a"]["status"] = "draft"
    # Tenants names a draft only to its members: a guest gets its id and status.
    env.events[HOST] = {"status": "draft", "name": None}
    env.hub.now = {"current": [NOW_ITEM], "next": []}
    text = text_of(await front(env))
    assert "Not open yet" in text and "Opening show" not in text
    # No empty poster: the platform's, as on a front door no event claims (#708).
    assert "lanstage-poster--platform" in text and "Crew & organisers" in text
    assert env.hub.asked_now == []


async def test_a_draft_shows_its_members_now_and_that_it_is_a_draft(env: Env) -> None:
    env.contexts["ev-a"]["status"] = "draft"
    env.events[HOST] = {"status": "draft"}
    env.hub.now = {"current": [NOW_ITEM], "next": []}
    text = text_of(await front(env, "u_a"))
    assert "Draft" in text and "Only the organisers see this event" in text
    assert "Opening show" in text and 'data-hub="now"' in text


async def test_an_archived_event_says_it_has_ended_and_keeps_the_menu(env: Env) -> None:
    env.contexts["ev-a"]["status"] = "archived"
    env.events[HOST] = {"status": "archived"}
    env.hub.now = {"current": [NOW_ITEM], "next": []}
    text = text_of(await front(env))
    assert "The event has ended" in text and "Thanks for coming." in text
    assert "Opening show" not in text and env.hub.asked_now == []
    assert 'href="/pizza/" data-hub="food"' in text


async def test_a_host_no_event_claims_answers_a_page_not_json(env: Env) -> None:
    r = await front(env, host="nobody.example.test")
    text = text_of(r)
    assert r.status_code == 404 and r.headers["content-type"].startswith("text/html")
    assert "No event here" in text and "lanstage-poster--platform" in text
    assert "Crew & organisers" in text


async def test_a_tenants_module_that_does_not_answer_gives_a_way_to_try_again(env: Env) -> None:
    r = await front(env, host=DOWN_HOST)
    text = text_of(r)
    assert r.status_code == 503 and r.headers["content-type"].startswith("text/html")
    assert "Couldn't load the event" in text and 'href="/">' in text and "Try again" in text


async def test_now_carries_the_alerts_card_and_its_question(env: Env) -> None:
    """U4 A (#1558): one card on Now, our own question behind it; alerts.js shows it."""
    env.hub.now = {"current": [NOW_ITEM], "next": []}
    env.hub.live = [URGENT]
    r = await front(env)
    assert 'data-alerts="now"' in r.text and " hidden>" in r.text
    assert "Know when plans change" in r.text
    assert "Get alerts from Demo Event" in text_of(r)
    assert "At most 6 an hour." in r.text
    assert "/notify/static/alerts.js" in r.text
    # Below the urgent banner, above Now's boxes (drawing ask-390); the question outside <main>.
    assert r.text.index("lanstage-front-door__urgent") < r.text.index('data-alerts="now"')
    assert r.text.index('data-alerts="now"') < r.text.index("Opening show")
    assert r.text.index("</main>") < r.text.index("data-alerts-sheet")


async def test_no_alerts_card_while_notifications_are_off_or_the_event_ended(env: Env) -> None:
    env.contexts["ev-a"]["flags"]["notify.enabled"] = False
    assert "data-alerts" not in (await front(env)).text
    env.contexts["ev-a"]["flags"]["notify.enabled"] = True
    env.contexts["ev-a"]["status"] = "archived"
    assert "data-alerts" not in (await front(env)).text
