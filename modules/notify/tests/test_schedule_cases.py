"""Schedule's small cases (#1573, from #1572's review and the comparison with the drawings): an
event closed to a guest says so before an agenda that is off; a visitor admin cannot vouch for
reads as a guest; crew items take no star; the star's post makes the API's checks; Followed is
the second filter; and "was 19:00" holds together on a phone."""

from __future__ import annotations

import re

import httpx
import pytest
from conftest import Env
from lanstage_kit.errors import AdminUnavailable
from test_schedule_page import (
    HOST,
    ITEMS,
    KINDS,
    card,
    get,
    item,
    row,
    star,
    text,
)
from topics import schedule


@pytest.fixture
async def page_env(env: Env) -> Env:
    env.hub.schedule = {"state": "ok", "items": ITEMS, "kinds": KINDS}
    assert (await env.register(schedule())).status_code == 200
    return env


CREW = item("it_crew", "Crew briefing", "2026-11-20T22:00:00Z", None, visibility="crew")


async def follows(env: Env) -> list[str]:
    async with env.db.tenant("ev-a") as conn:
        rows = await conn.fetch("SELECT entity_id FROM notify_follows ORDER BY 1")
    return [r["entity_id"] for r in rows]


async def test_a_guest_a_closed_event_keeps_out_is_told_so_even_with_the_agenda_off(
    page_env: Env,
) -> None:
    """Every entry of the menu would lead to the same refusal, so the refusal comes first."""
    ctx = page_env.contexts["ev-a"]
    ctx["flags"] = {"agenda.enabled": False}
    ctx["status"] = "draft"
    t = text(await get(page_env))
    assert "Not open yet" in t and "No schedule here" not in t
    assert 'class="lanstage-hubbar"' not in t
    # A member of the draft reads that the run of show is off, with the menu.
    t = text(await get(page_env, user="u_a"))
    assert "No schedule here" in t and 'class="lanstage-hubbar"' in t
    ctx["status"] = "live"
    ctx["info_page_mode"] = "sign_in"
    t = text(await get(page_env))
    assert "For members" in t and "No schedule here" not in t
    assert 'class="lanstage-hubbar"' not in t


async def test_with_admin_down_a_session_cookie_reads_as_a_guest(
    page_env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def down(cookie: str | None) -> None:
        raise AdminUnavailable("admin unreachable")

    headers = page_env.rights.sign_in("u_a")
    monkeypatch.setattr(page_env.rights, "session", down)
    async with page_env.client(HOST) as c:
        r = await c.get("/schedule", headers=headers)
    assert r.status_code == 200
    assert page_env.hub.asked_schedule[-1] == (HOST, None, "198.51.100.7")


async def test_a_crew_item_takes_no_star_and_no_promise(page_env: Env) -> None:
    page_env.hub.schedule = {"state": "ok", "items": [*ITEMS, CREW], "kinds": KINDS}
    r = await get(page_env, "/schedule?day=2026-11-20", user="u_a")
    assert "lanstage-sched__star" not in row(r, "it_crew")
    assert "lanstage-sched__star" in row(r, "it_movie")
    t = card(await get(page_env, "/schedule/it_crew", user="u_a"))
    assert "lanstage-sched__star" not in t and "We tell you" not in t


async def test_a_crew_item_next_still_stands_beside_the_list(page_env: Env) -> None:
    """The agenda hands crew items to whoever may read them; with nothing running, the next of
    them stands beside the list on a PC and is marked, starless (#1575's review)."""
    crew = item("it_crew", "Crew briefing", "2026-11-20T18:00:00Z", None, visibility="crew")
    show = item("it_show", "Show", "2026-11-20T19:00:00Z", None)
    page_env.hub.schedule = {"state": "ok", "items": [crew, show], "kinds": KINDS}
    r = await get(page_env, "/schedule?day=2026-11-20", user="u_a")
    assert 'aria-current="true"' in row(r, "it_crew")
    assert 'aria-current="true"' not in row(r, "it_show")
    aside = card(r)
    assert "Crew briefing" in aside and "lanstage-sched__star" not in aside


async def test_the_stars_post_makes_the_apis_checks(env: Env) -> None:
    """No `schedule` topic with a personal part, or the agenda off: the post stores nothing."""
    env.hub.schedule = {"state": "ok", "items": ITEMS, "kinds": KINDS}
    r = await star(env, "it_movie", True)
    assert r.status_code == 303 and r.headers["location"] == "/notify/schedule?day=2026-11-20"
    assert await follows(env) == []
    assert (await env.register(schedule())).status_code == 200
    env.contexts["ev-a"]["flags"] = {"agenda.enabled": False}
    r = await star(env, "it_movie", True)
    assert r.status_code == 303 and await follows(env) == []
    env.contexts["ev-a"]["flags"] = {}
    await star(env, "it_movie", True)
    assert await follows(env) == ["it_movie"]


async def test_followed_is_the_second_filter(page_env: Env) -> None:
    t = text(await get(page_env, user="u_a"))
    chips = re.findall(r'class="lanstage-chip"[^>]*>([^<]+)</a>', t)
    assert chips == ["All", "Followed", "Food", "Social", "Tournament"]


async def test_the_old_time_does_not_break_from_was(page_env: Env) -> None:
    r: httpx.Response = await get(page_env)
    assert "Stage · was\u00a019:00" in text(r).replace("&nbsp;", "\u00a0")
