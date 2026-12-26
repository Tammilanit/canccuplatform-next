"""Schedule at `/notify/schedule` and one item's page (#1556; drawings sched-390, item-390 and
sched-1280): one list per day with the day switch and the filters, what runs now marked, delays
with the old time, cancelled items struck through, a star on each row that can be followed; a guest
reads it all without signing in and is asked to sign in by a star; an item that was removed or is
over says so (E7); an unchanged answer is a 304 (D6); and the closed, draft, archived and
agenda-off states say so."""

from __future__ import annotations

import gzip
import html
import os
import re
from pathlib import Path
from typing import Any

import httpx
import pytest
from conftest import Env, speak
from topics import schedule

from lanstage_notify import schedule_page
from lanstage_notify.hub import HubReader

HOST = "a.example.test"


def item(item_id: str, title: str, starts: str, ends: str | None, **over: Any) -> dict[str, Any]:
    return {
        "id": item_id,
        "title": title,
        "kind": "activity",
        "starts_at": starts,
        "ends_at": ends,
        "planned_starts_at": starts,
        "planned_ends_at": ends,
        "delay_minutes": 0,
        "location": "Stage",
        "visibility": "public",
        "status": "scheduled",
        "notify_channels": ["push"],
        **over,
    }


# NOW is 2026-11-20 17:00 UTC, a Friday; the event's zone is UTC.
ITEMS = [
    item("it_board", "Board games corner", "2026-11-20T15:00:00Z", "2026-11-20T16:30:00Z",
         location="Lounge"),
    item("it_dinner", "Dinner", "2026-11-20T16:30:00Z", "2026-11-20T18:55:00Z", kind="meal",
         location="Café"),
    item("it_semis", "Demo Game Cup, semis", "2026-11-20T19:15:00Z", "2026-11-20T20:15:00Z",
         planned_starts_at="2026-11-20T19:00:00Z", delay_minutes=15, kind="tournament",
         description="Best of three."),
    item("it_walk", "Cosplay walk", "2026-11-20T19:30:00Z", None, status="cancelled"),
    item("it_movie", "Movie night", "2026-11-20T21:30:00Z", None, location="Lounge"),
    item("it_quiet", "Quiet hours", "2026-11-21T02:00:00Z", "2026-11-21T08:00:00Z",
         kind="quiet_hours", location=None),
    item("it_sat", "Breakfast", "2026-11-21T09:00:00Z", None, kind="meal", location="Café"),
]  # fmt: skip
KINDS = {"meal": "Food", "tournament": "Tournament", "activity": "Social"}


@pytest.fixture
async def page_env(env: Env) -> Env:
    env.hub.schedule = {"state": "ok", "items": ITEMS, "kinds": KINDS}
    assert (await env.register(schedule())).status_code == 200
    return env


async def get(
    env: Env, path: str = "/schedule", user: str | None = None, **headers: str
) -> httpx.Response:
    h = (env.rights.sign_in(user) if user else {}) | headers
    async with env.client(HOST) as c:
        return await c.get(path, headers=h)


async def star(env: Env, item_id: str, on: bool, user: str | None = "u_a") -> httpx.Response:
    h = env.rights.sign_in(user) if user else {}
    data = {"follow": "1" if on else "0", "back": "/notify/schedule?day=2026-11-20"}
    async with env.client(HOST) as c:
        return await c.post(f"/schedule/{item_id}/follow", data=data, headers=h)


def text(r: httpx.Response) -> str:
    return html.unescape(r.text)


def card(r: httpx.Response) -> str:
    found = re.search(r'<article class="lanstage-sched__card">.*?</article>', r.text)
    assert found is not None
    return html.unescape(found.group(0))


def row(r: httpx.Response, item_id: str) -> str:
    found = re.search(
        rf'<li class="lanstage-sched__row[^"]*"[^>]*>'
        rf'<a [^>]*href="/notify/schedule/{item_id}".*?</li>',
        r.text,
    )
    assert found is not None, item_id
    return found.group(0)


async def test_a_starter_kind_reads_in_the_pages_language_a_named_one_as_written(
    page_env: Env,
) -> None:
    # #1604: "Meal" and "Tournament" are the starter set's own names, so a Finnish reader reads
    # them in Finnish; "Social" is the organisers' name for `activity` and stays as they wrote it.
    page_env.hub.schedule = {"state": "ok", "items": ITEMS, "kinds": {**KINDS, "meal": "Meal"}}
    speak(page_env, "ev-a", "fi")
    chips = re.findall(r'class="lanstage-chip"[^>]*>([^<]+)</a>', text(await get(page_env)))
    assert chips == ["Kaikki", "Ruokailu", "Social", "Turnaus"]


async def test_a_guest_reads_the_day_as_the_run_of_the_show(page_env: Env) -> None:
    r = await get(page_env)
    assert r.status_code == 200
    t = text(r)
    assert "lanstage-surface--hub" in t
    # Friday's items in order; Saturday's behind the day switch.
    assert t.index("Board games corner") < t.index("Dinner") < t.index("Movie night")
    assert "Breakfast" not in t and 'href="/notify/schedule?day=2026-11-21"' in t
    assert 'aria-current="page"><span>Fri</span> <span>20</span>' in t
    # The filters: All, the kinds in use (not quiet hours), and no Followed for a guest.
    chips = re.findall(r'class="lanstage-chip"[^>]*>([^<]+)</a>', t)
    assert chips == ["All", "Food", "Social", "Tournament"]
    # What runs now, a delay with the old time, a cancelled item, an item that is over.
    assert "lanstage-sched__row--now" in row(r, "it_dinner") and ">Now<" in row(r, "it_dinner")
    assert "Café · until 18:55" in html.unescape(row(r, "it_dinner"))
    assert "+15 min" in row(r, "it_semis") and "Stage · was\u00a019:00" in row(r, "it_semis")
    assert "lanstage-sched__row--cancelled" in row(r, "it_walk") and "Cancelled" in row(
        r, "it_walk"
    )
    assert "lanstage-sched__row--done" in row(r, "it_board")
    # A star only on what is still ahead; a guest's leads to signing in and back to the item.
    for gone in ("it_board", "it_dinner", "it_walk"):
        assert "lanstage-sched__star" not in row(r, gone)
    assert 'href="/admin/sign-in?next=%2Fnotify%2Fschedule%2Fit_movie"' in row(r, "it_movie")
    # Read as the guest: the hostname, no cookie, the visitor's address for the info-page mode.
    assert page_env.hub.asked_schedule[-1] == (HOST, None, "198.51.100.7")


async def test_the_day_switch_and_a_kind_filter(page_env: Env) -> None:
    t = text(await get(page_env, "/schedule?day=2026-11-21"))
    assert "Breakfast" in t and "Quiet hours" in t and "Dinner" not in t
    assert "Until 08:00" in t
    t = text(await get(page_env, "/schedule?day=2026-11-20&kind=meal"))
    assert "Dinner" in t and "Movie night" not in t
    t = text(await get(page_env, "/schedule?day=2026-11-20&kind=nope"))
    assert "Nothing of this kind on this day" in t


async def test_a_guest_reads_an_item_and_is_asked_to_sign_in_to_follow(page_env: Env) -> None:
    r = await get(page_env, "/schedule/it_semis")
    t = text(r)
    assert r.status_code == 200
    assert (
        "lanstage-sched--item" in t and '<h1 class="lanstage-sched__head">Demo Game Cup, semis' in t
    )
    assert "Fri 20 · Stage" in t and "Best of three." in t
    assert '<s class="lanstage-sched__was">19:00</s>' in t
    assert "Sign in to follow it" in t
    assert 'href="/admin/sign-in?next=%2Fnotify%2Fschedule%2Fit_semis"' in t


async def test_a_member_follows_and_unfollows_and_the_followed_filter_lists_them(
    page_env: Env,
) -> None:
    r = await star(page_env, "it_movie", True)
    assert r.status_code == 303 and r.headers["location"] == "/notify/schedule?day=2026-11-20"
    await star(page_env, "it_semis", True)
    r = await get(page_env, user="u_a")
    assert 'aria-pressed="true"' in row(r, "it_movie") and 'aria-pressed="true"' in row(
        r, "it_semis"
    )
    assert "Followed</a>" in r.text
    t = text(await get(page_env, "/schedule?day=2026-11-20&kind=followed", user="u_a"))
    assert "Movie night" in t and "Demo Game Cup, semis" in t and "Dinner" not in t
    page = text(await get(page_env, "/schedule/it_movie", user="u_a"))
    assert (
        "Following" in page and "We tell you 10 minutes before it starts, and if it moves." in page
    )
    await star(page_env, "it_movie", False)
    async with page_env.client(HOST) as c:
        r = await c.get("/api/notify/me/follows", headers=page_env.rights.sign_in("u_a"))
    assert [f["entity_id"] for f in r.json()["follows"]] == ["it_semis"]


async def test_a_star_needs_a_member_by_todays_seam(
    page_env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    """P11: a fake membership that says no: no star to post, the item says following is for
    members, and a post makes no follow."""
    monkeypatch.setattr(schedule_page, "is_member", lambda user_id: False)
    r = await get(page_env, user="u_a")
    assert 'href="/notify/schedule/it_movie"' in row(r, "it_movie")
    assert "lanstage-sched__follow" not in r.text
    assert "Followed</a>" not in r.text
    t = text(await get(page_env, "/schedule/it_movie", user="u_a"))
    assert "Following is for the event's members." in t and 'href="/notify/join"' in t
    r = await star(page_env, "it_movie", True)
    assert r.status_code == 303 and r.headers["location"] == "/notify/schedule/it_movie"
    async with page_env.db.tenant("ev-a") as conn:
        assert await conn.fetchval("SELECT count(*) FROM notify_follows") == 0


async def test_a_guests_star_post_goes_to_sign_in_and_back(page_env: Env) -> None:
    r = await star(page_env, "it_movie", True, user=None)
    assert r.status_code == 303
    assert r.headers["location"] == "/admin/sign-in?next=%2Fnotify%2Fschedule%2Fit_movie"


async def test_a_removed_item_and_one_that_is_over_say_so(page_env: Env) -> None:
    r = await get(page_env, "/schedule/it_gone")
    assert r.status_code == 404 and "This item is not on the schedule" in text(r)
    assert 'class="lanstage-hubbar"' in r.text  # the menu stays, so the way on is there
    t = card(await get(page_env, "/schedule/it_board", user="u_a"))
    assert "This item is over" in t and "lanstage-sched__star" not in t
    t = card(await get(page_env, "/schedule/it_walk", user="u_a"))
    assert "This item will not happen." in t and "lanstage-sched__star" not in t


async def test_an_unchanged_answer_is_a_304(page_env: Env) -> None:
    first = await get(page_env, user="u_a")
    tag = first.headers["etag"]
    assert first.headers["cache-control"] == "private, no-cache"
    # The page carries its own tag, so live.js's first read after a load can be a 304 too.
    assert f'<main class="lanstage-sched-page" data-etag="{html.escape(tag)}">' in first.text
    again = await get(page_env, user="u_a", **{"if-none-match": tag})
    assert again.status_code == 304 and again.content == b""
    page_env.hub.schedule["items"] = [*ITEMS[:-1], {**ITEMS[-1], "title": "Brunch"}]
    changed = await get(page_env, "/schedule?day=2026-11-21", user="u_a", **{"if-none-match": tag})
    assert changed.status_code == 200 and "Brunch" in changed.text


async def test_the_page_and_its_files_come_gzipped(page_env: Env) -> None:
    r = await get(page_env, **{"accept-encoding": "gzip"})
    assert r.headers["content-encoding"] == "gzip" and "Movie night" in r.text
    async with page_env.client(HOST) as c:
        css = await c.get("/static/ui.css", headers={"accept-encoding": "gzip"})
        plain = await c.get("/static/live.js", headers={"accept-encoding": "identity"})
    assert css.headers["content-encoding"] == "gzip" and ".lanstage-chip" in css.text
    assert len(gzip.compress(css.content)) < len(css.content)
    assert "content-encoding" not in plain.headers and "if-none-match" in plain.text


async def test_the_states_say_so(page_env: Env) -> None:
    ctx = page_env.contexts["ev-a"]
    ctx["flags"] = {"agenda.enabled": False}
    t = text(await get(page_env))
    assert "No schedule here" in t and 'href="/notify/schedule"' not in t.split("<main")[0]
    ctx["flags"] = {}
    ctx["status"] = "draft"
    t = text(await get(page_env))
    assert "Not open yet" in t and "lanstage-hubhead" not in t and "Movie night" not in t
    t = text(await get(page_env, user="u_a"))
    assert "Draft" in t and "Movie night" in t
    ctx["status"] = "archived"
    t = text(await get(page_env, user="u_a"))
    assert "The event has ended" in t and "Movie night" in t and "lanstage-sched__star" not in t
    ctx["status"] = "live"
    ctx["info_page_mode"] = "sign_in"
    t = text(await get(page_env))
    assert "For members" in t and "Movie night" not in t
    ctx["info_page_mode"] = "public"
    page_env.hub.schedule = {"state": "closed"}
    assert "For members" in text(await get(page_env))
    page_env.hub.schedule = {"state": "down"}
    r = await get(page_env)
    assert r.status_code == 503 and "Couldn't load the schedule" in text(r)


async def test_schedule_is_in_the_menu_and_marked(page_env: Env) -> None:
    t = await get(page_env)
    assert re.search(r'href="/notify/schedule"[^>]*aria-current="page"', t.text)


async def test_old_links_land_on_schedule(page_env: Env) -> None:
    async with page_env.client(HOST) as c:
        one = await c.get("/agenda/it_semis")
        whole = await c.get("/agenda")
    assert (one.status_code, one.headers["location"]) == (308, "/notify/schedule/it_semis")
    assert whole.headers["location"] == "/notify/schedule"


async def test_the_reader_asks_the_agenda_as_the_person() -> None:
    """hub.agenda_schedule: the items and the kinds' names as the person reads them; the
    info-page mode's 403 is `closed`; anything else that fails is `down`, never an error."""
    answers: dict[str, httpx.Response] = {}
    seen: list[httpx.Request] = []

    def answer(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return answers[request.url.path]

    reader = HubReader(
        "http://tenants:8080",
        "http://agenda:8080",
        httpx.AsyncClient(transport=httpx.MockTransport(answer)),
    )
    answers["/api/agenda/items"] = httpx.Response(200, json={"items": ITEMS[:1]})
    answers["/api/agenda/kinds"] = httpx.Response(200, json={"kinds": [{"key": "a", "name": "A"}]})
    read = await reader.agenda_schedule(HOST, "lanstage_session=s", "203.0.113.9")
    assert read == {"state": "ok", "items": ITEMS[:1], "kinds": {"a": "A"}}
    assert {r.headers["cookie"] for r in seen} == {"lanstage_session=s"}
    assert {r.headers["x-forwarded-for"] for r in seen} == {"203.0.113.9"}
    answers["/api/agenda/kinds"] = httpx.Response(500)
    read = await reader.agenda_schedule(HOST, None)
    assert read["state"] == "ok" and read["kinds"] == {}
    answers["/api/agenda/items"] = httpx.Response(
        403, json={"error": {"code": "info_pages_closed"}}
    )
    assert (await reader.agenda_schedule(HOST, None))["state"] == "closed"
    answers["/api/agenda/items"] = httpx.Response(502)
    assert (await reader.agenda_schedule(HOST, None))["state"] == "down"


FIXTURES = Path(__file__).resolve().parent / "fixtures"
"""Schedule's pages as drawn here, which theming's schedule-themes.browser.test.ts lays out in
each demo theme: rewrite them with LANSTAGE_WRITE_FIXTURES=1 when the views change."""


@pytest.mark.parametrize("lang", ["en", "fi"])
@pytest.mark.parametrize(
    ("name", "path", "user"),
    [
        ("schedule-list.html", "/schedule?day=2026-11-20", "u_a"),
        ("schedule-item.html", "/schedule/it_semis", "u_a"),
        ("schedule-guest.html", "/schedule?day=2026-11-21", None),
    ],
)
async def test_the_fixtures_are_the_pages_as_drawn(
    page_env: Env, name: str, path: str, user: str | None, lang: str
) -> None:
    # The Finnish twin (#1601): theming's browser tests check both languages fit.
    if lang == "fi":
        speak(page_env, "ev-a", "fi")
        name = name.replace(".html", "-fi.html")
    await star(page_env, "it_movie", True)
    r = await get(page_env, path, user=user)
    found = re.search(r'<main class="lanstage-sched-page"[^>]*>.*</main>', r.text)
    assert found is not None
    # Without the tag, which changes with every word of the page and is no part of its look.
    drawn = re.sub(r' data-etag="[^"]*"', "", found.group(0), count=1) + "\n"
    if os.environ.get("LANSTAGE_WRITE_FIXTURES") == "1":
        (FIXTURES / name).write_text(drawn, encoding="utf-8")
    assert (FIXTURES / name).read_text(encoding="utf-8") == drawn
