"""The bell page, `/notify/news` (#1558; U3 A, U6 A, D9 A of the App track's plan): the news first,
then what we tell you about as switches, the cap and quiet hours in one line, and for somebody
signed in their devices and Discord messages. Drawn for whoever the request names: a session, and
this browser's subscription by its token (alerts.js reads the page again with it)."""

from __future__ import annotations

import os
import re
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
from conftest import NOW, Env, at, speak
from topics import play, reminder, schedule


def event_topic(key: str, owner: str, event: str, title: str, *, on: bool) -> dict[str, Any]:
    """A topic with an event part only, of the shape the contract's table gives it."""
    return {
        "key": key,
        "owner": owner,
        "title": title,
        "parts": {
            "event": {
                "scope": "event",
                "channels": ["push", "discord_dm"],
                "defaults": {"push": on, "discord_dm": False},
            }
        },
        "triggers": [
            {
                "event": event,
                "part": "event",
                "audience": {"value": "public"},
                "title": "{data.title}",
                "body": "{data.body}",
                "expires_after_minutes": 60,
            }
        ],
    }


async def topics(env: Env) -> None:
    await env.register(schedule())
    for key, owner, event, title, on in [
        ("announcements", "moments", "moments.announcement.sent", "Announcements", True),
        ("food", "pizza", "pizza.order.opened", "Food", False),
        ("tournament", "tournament", "tournament.registration.opened", "Tournament", False),
    ]:
        await env.register(event_topic(key, owner, event, title, on=on))
    await env.register(play())


def bearer(token: str) -> dict[str, str]:
    return {"authorization": f"Bearer {token}"}


def switch(html: str, topic: str, part: str = "event", channel: str = "push") -> str:
    found = re.search(
        rf'<input[^>]*data-topic="{topic}"[^>]*data-part="{part}"[^>]*data-channel="{channel}"[^>]*>',
        html,
    )
    assert found is not None, (topic, part, channel)
    return found.group(0)


async def page(env: Env, headers: dict[str, str] | None = None) -> Any:
    async with env.client() as c:
        return await c.get("/news", headers=headers or {})


async def test_a_guest_reads_the_news_and_the_starting_choices(env: Env) -> None:
    await topics(env)
    await env.emit("ev-a", "agenda.reminder.triggered", reminder(), id="e1")
    crew = reminder("attendees", title="Crew dinner")
    await env.emit("ev-a", "agenda.reminder.triggered", crew, id="e2")
    r = await page(env)
    assert r.status_code == 200, r.text
    html = r.text
    assert "lanstage-news__item" in html and "Dinner at" in html
    assert "Crew dinner" not in html  # attendees only
    assert html.index(">News<") < html.index("What we tell you about")
    labels = re.findall(r'class="lanstage-news__name">([^<]+)<', html)
    assert labels == ["Schedule", "From the crew", "Your own things", "Food", "Tournament"]
    assert " checked" in switch(html, "schedule")
    assert " checked" in switch(html, "announcements")
    assert " checked" not in switch(html, "food")
    assert " checked" not in switch(html, "tournament")
    own = switch(html, "own", "personal")
    assert " disabled" in own and " checked" not in own  # a guest signs in for their own things
    assert "/admin/sign-in?next=%2Fnotify%2Fnews" in html
    assert "At most 6 an hour." in html
    assert "data-alerts" in html and "/notify/static/alerts.js" in html
    assert 'data-hub="news" aria-current="page"' in html or (
        'aria-current="page"' in html and 'data-hub="news"' in html
    )


async def test_this_browser_s_switches_come_from_its_subscription(env: Env) -> None:
    await topics(env)
    sub = (await env.subscribe("g1", preferences={"schedule": {"event": False}})).json()
    html = (await page(env, bearer(sub["subscription_token"]))).text
    assert " checked" not in switch(html, "schedule")
    assert " disabled" not in switch(html, "schedule")
    assert f'data-subscription="{sub["id"]}"' in html
    # Without its token the page knows no subscription: the switches wait for alerts to be on.
    html = (await page(env)).text
    assert " disabled" in switch(html, "schedule") and "data-subscription=" not in html


async def test_a_member_s_token_names_its_subscription_after_the_session_ends(env: Env) -> None:
    await topics(env)
    member = env.rights.sign_in("u_a")
    sub = (await env.subscribe("u1", member, preferences={"schedule": {"event": False}})).json()
    # The session has ended (4 h idle): the browser still holds its token, and pushes still come,
    # so the page must still name the subscription, or alerts.js drops the token.
    html = (await page(env, bearer(sub["subscription_token"]))).text
    assert f'data-subscription="{sub["id"]}"' in html
    assert " checked" not in switch(html, "schedule")
    # Somebody else signed in on that browser does not get the member's subscription.
    other = env.rights.sign_in("u_b")
    html = (await page(env, {**other, **bearer(sub["subscription_token"])})).text
    assert "data-subscription=" not in html


async def test_held_and_capped_news_shows_with_a_mark(env: Env) -> None:
    await topics(env)
    sub = (await env.subscribe("g1")).json()
    await env.emit("ev-a", "agenda.reminder.triggered", reminder(title="Held one"), id="e1")
    capped = reminder(id="it2", title="Capped one")
    await env.emit("ev-a", "agenda.reminder.triggered", capped, id="e2")
    async with env.db.tenant("ev-a") as conn:
        rows = await conn.fetch(
            "SELECT d.id, n.title FROM notify_deliveries d"
            " JOIN notify_notifications n ON n.id = d.notification_id"
        )
        for row in rows:
            status = "held" if row["title"].startswith("Held") else "capped"
            await conn.execute(
                "UPDATE notify_deliveries SET status = $2 WHERE id = $1", row["id"], status
            )
    html = (await page(env, bearer(sub["subscription_token"]))).text
    assert "Held: quiet hours" in html and "Not pushed: limit" in html
    # Another browser's deliveries mark nothing here.
    assert "Held: quiet hours" not in (await page(env)).text


async def test_the_line_names_the_cap_and_the_quiet_hours(env: Env) -> None:
    await topics(env)
    env.settings.values["ev-a"] = {"hourly_cap": 4}
    async with env.db.tenant("ev-a") as conn:
        await conn.execute(
            "INSERT INTO notify_quiet_hours (item_id, visibility, status, starts_at, ends_at)"
            " VALUES ('q1', 'public', 'scheduled', $1, $2)",
            env.clock[0].replace(hour=2) + timedelta(days=1),
            env.clock[0].replace(hour=8) + timedelta(days=1),
        )
    html = (await page(env)).text
    assert "At most 4 an hour. From 02:00 to 08:00 only urgent ones come through." in html


async def test_a_member_sees_their_own_news_devices_and_discord(env: Env) -> None:
    await topics(env)
    member = env.rights.sign_in("u_a")
    here = (await env.subscribe("u1", member)).json()
    there = (await env.subscribe("u2", {**member, "user-agent": "Mozilla/5.0 (iPhone)"})).json()
    other = (await env.subscribe("u3", env.rights.sign_in("u_b"))).json()
    data = {"user_ids": ["u_a"], "game": "Chess", "host": "Host", "at": at(60)}
    await env.emit("ev-a", "games.session.invited", data, id="e3")
    html = (await page(env, {**member, **bearer(here["subscription_token"])})).text
    assert "Chess with Host" in html
    assert " disabled" not in switch(html, "own", "personal")
    devices = re.findall(r'data-device="([^"]+)"', html)
    assert sorted(devices) == sorted([here["id"], there["id"]])
    assert "This device" in html and "Phone" in html
    assert "Discord messages" in html and 'data-channel="discord_dm"' in html
    assert "data-dm-fallback" in html
    async with env.client() as c:
        gone = await c.post(f"/news/devices/{there['id']}/remove", headers=member)
        assert gone.status_code == 303 and gone.headers["location"] == "/notify/news"
        kept = await c.post(f"/news/devices/{other['id']}/remove", headers=member)
        assert kept.status_code == 303
    async with env.db.tenant("ev-a") as conn:
        left = {r["id"] for r in await conn.fetch("SELECT id FROM notify_subscriptions")}
    assert left == {here["id"], other["id"]}


async def test_a_guest_has_no_devices_or_discord(env: Env) -> None:
    await topics(env)
    html = (await page(env)).text
    assert "data-device=" not in html and "Discord messages" not in html


async def test_the_page_is_off_while_notifications_are(env: Env) -> None:
    await topics(env)
    env.contexts["ev-a"]["flags"]["notify.enabled"] = False
    r = await page(env)
    assert r.status_code == 200
    assert "Notifications are not on at this event" in r.text
    assert "data-topic=" not in r.text and "data-alerts" not in r.text


async def test_a_closed_event_shows_a_guest_nothing(env: Env) -> None:
    await topics(env)
    await env.emit("ev-a", "agenda.reminder.triggered", reminder(), id="e1")
    env.contexts["ev-a"]["info_page_mode"] = "sign_in"
    html = (await page(env)).text
    assert "Dinner at" not in html and "lanstage-hubbar" not in html


FIXTURES = Path(__file__).resolve().parent / "fixtures"
"""The bell page and the question as drawn here, which theming's news-themes.browser.test.ts lays
out in each demo theme: rewrite them with LANSTAGE_WRITE_FIXTURES=1 when the views change."""
# The drawings' made-up news (bell-390, bell-1280): topic, part, title, body, minutes before NOW.
DRAWN = [
    ("tournament", "personal", "Your match is at 20:40", "Go to the stage by 20:35", 1),
    ("announcements", "event", "Pizza is here!", "From the crew", 3),
    ("schedule", "event", "Cup semis moved to 21:15", "15 minutes later", 25),
    ("game", "personal", "Space Pilots is hot", "9 people playing right now", 44),
    ("food", "event", "Pizza order is open", "Closes 20:45", 70),
]


async def drawn_news(env: Env) -> None:
    async with env.db.tenant("ev-a") as conn:
        for i, (topic, part, title, body, ago) in enumerate(DRAWN):
            await conn.execute(
                "INSERT INTO notify_notifications (id, topic, part, audience, user_id, title,"
                " body, url, channels, source_event_id, created_at, expires_at)"
                " VALUES ($1, $2, $3, $4, $5, $6, $7, $8, '{push}', $1, $9, $10)",
                f"n{i}",
                topic,
                part,
                "personal" if part == "personal" else "public",
                "u_a" if part == "personal" else None,
                title,
                body,
                "/notify/schedule/it_semis" if topic == "schedule" else None,
                NOW - timedelta(minutes=ago),
                NOW + timedelta(hours=2),
            )


@pytest.mark.parametrize("lang", ["en", "fi"])
@pytest.mark.parametrize("name", ["news-member.html", "news-guest.html", "alerts-ask.html"])
async def test_the_fixtures_are_the_pages_as_drawn(env: Env, name: str, lang: str) -> None:
    # The Finnish twin (#1601): theming's browser tests check both languages fit.
    if lang == "fi":
        speak(env, "ev-a", "fi")
        name = name.replace(".html", "-fi.html")
    await topics(env)
    await drawn_news(env)
    member = env.rights.sign_in("u_a")
    sub = (await env.subscribe("u1", member)).json()
    env.contexts["ev-a"]["time_zone"] = "Europe/Helsinki"
    if name == "alerts-ask.html":
        async with env.client() as c:
            r = await c.get("/")
        # Now draws its boxes between the card and the question (#1557): the look is the two.
        card = re.search(r'<section class="lanstage-alerts.*?</section>', r.text, re.S)
        ask = re.search(r'<dialog class="lanstage-alerts-sheet.*?</dialog>', r.text, re.S)
        assert card is not None and ask is not None
        found = re.fullmatch(r".*", card.group(0) + ask.group(0), re.S)
    else:
        headers = {**member, **bearer(sub["subscription_token"])} if "member" in name else {}
        r = await page(env, headers)
        found = re.search(r'<main class="lanstage-news-page">.*</main>', r.text, re.S)
    assert found is not None
    # Ids that change with every run are no part of the look.
    drawn = re.sub(r'(data-subscription|data-device)="[^"]*"', r'\1="x"', found.group(0))
    drawn = re.sub(r"/devices/[^/]+/remove", "/devices/x/remove", drawn) + "\n"
    drawn = re.sub(r"lanstage-news-\d+", "lanstage-news-n", drawn)
    if os.environ.get("LANSTAGE_WRITE_FIXTURES") == "1":
        (FIXTURES / name).write_text(drawn, encoding="utf-8")
    assert (FIXTURES / name).read_text(encoding="utf-8") == drawn
