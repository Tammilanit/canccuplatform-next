"""Now, the hub's first page at `/` (#1557; drawings now-390, guest-390 and now-1280 of the App
track's plan): each box there when it has something to say and gone when not, a module that is
off or down leaving its box out, what a guest may see, the place from the screen's code, and an
unchanged answer as a 304."""

from __future__ import annotations

import html
import os
import re
from datetime import timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from conftest import NOW, Env, at, speak

from lanstage_notify import front_door

HOST = "a.example.test"
NOW_ITEM = {
    "id": "it_dinner",
    "title": "Dinner",
    "location": "Café",
    "starts_at": at(-30),
    "ends_at": at(55),
    "delay_minutes": 0,
}
NEXT_ITEM = {
    "id": "it_semis",
    "title": "Demo Game Cup, semis",
    "location": "Stage",
    "starts_at": at(75),
    "planned_starts_at": at(60),
    "ends_at": at(135),
    "delay_minutes": 15,
}
MESSAGE = {
    "id": "an_1",
    "level": "info",
    "title": "Pizza is here!",
    "sent_at": at(-8),
    "expires_at": at(20),
}
ORDER = {
    "id": "or_2",
    "state": "open",
    "closes_at": at(45),
    "people_count": 5,
    "stale": False,
    "pizzeria": {"name": "Demo Pizza"},
}
SURGE = {"game": {"id": "g_space", "name": "Space Pilots", "cover_url": None}, "players": 9}
SCREEN = {
    "zone": {"key": "main", "name": "Main hall"},
    "regions": [
        {"id": "header", "role": "header", "order": [0], "claim": None,
         "widgets": [{"widget": "clock", "view": {}}]},
        {"id": "hero", "role": "hero", "order": [0], "claim": None,
         "widgets": [{"widget": "leaderboard", "view": {"title": "Cup standings"}}]},
    ],
}  # fmt: skip
WIFI = [{"ssid": "demo-guest", "password": "pizza-1234", "visibility": "public"}]
CARDS: dict[str, list[dict[str, Any]] | None] = {
    "tournament": [
        {"key": "match:m1", "at": at(100), "title": "Your match",
         "text": "Team Alpha vs Team Gamma · Stage", "url": "/notify/play"},
    ],
    "pizza": [
        {"key": "order:o1", "at": at(90), "title": "Your pizza",
         "text": "On the way, about 15 min", "url": "/pizza/orders/o1"},
    ],
}  # fmt: skip


@pytest.fixture
def full(env: Env) -> Env:
    """Every box has something to say."""
    env.hub.now = {"current": [NOW_ITEM], "next": [NEXT_ITEM]}
    env.hub.live = [MESSAGE]
    env.hub.wifi = list(WIFI)
    env.sources.screen = SCREEN
    env.sources.orders = [ORDER]
    env.sources.surge = SURGE
    env.sources.cards = dict(CARDS)
    return env


async def get(
    env: Env, path: str = "/", user: str | None = None, *rights: str, **headers: str
) -> httpx.Response:
    h = (env.rights.sign_in(user, *rights) if user else {}) | headers
    async with env.client(HOST) as c:
        return await c.get(path, headers=h)


def text(r: httpx.Response) -> str:
    return html.unescape(r.text)


def boxes(r: httpx.Response) -> list[str]:
    return re.findall(r'data-box="([a-z-]+)"', r.text)


async def test_a_guest_reads_every_box_but_nothing_personal_and_no_password(full: Env) -> None:
    r = await get(full)
    t = text(r)
    assert r.status_code == 200 and "lanstage-surface--hub" in t
    # Two columns on a PC: what is on in the first, the rest beside it (now-1280).
    assert boxes(r) == ["now", "next", "hot", "message", "pizza", "venue"]
    assert "Now · Main hall" in t and "Dinner" in t and "Café · until 17:55" in t
    assert '<progress class="lanstage-now__progress" max="85" value="30"' in t
    assert "18:15" in t and "Demo Game Cup, semis" in t and "Stage · was 18:00" in t
    assert "+15 min" in t
    assert "Pizza is here!" in t and "From the crew · 16:52" in t
    assert "Pizza order is open" in t and "Closes 17:45 · 5 people in" in t
    assert 'href="/pizza/orders/or_2"' in t and ">Join<" in t
    assert "Hot now" in t and "Space Pilots" in t and "playing right now" in t
    assert 'href="/games/g_space"' in t
    assert "demo-guest" in t and "Sign in to see the password" in t
    assert "pizza-1234" not in t
    assert "On the big screen" in t and "Main hall · Cup standings" in t
    # Nothing of anybody's own: no For you, and no module asked for a summary.
    assert "For you" not in t and full.sources.asked_cards == []
    assert full.hub.asked_now == [(HOST, None)] and full.sources.asked_orders == [None]


async def test_a_member_sees_for_you_in_time_order_and_the_password_behind_a_tap(
    full: Env,
) -> None:
    r = await get(full, "/", "u_a")
    t = text(r)
    # First in the side column on a PC; the phone puts it on top (now.css, its order).
    assert boxes(r) == ["now", "next", "hot", "for-you", "message", "pizza", "venue"]
    mine = t[t.index('data-box="for-you"') : t.index('data-box="message"')]
    assert mine.index("Your pizza") < mine.index("Your match")
    assert "18:30" in mine and "On the way, about 15 min" in mine and "18:40" in mine
    assert 'href="/pizza/orders/o1"' in mine
    assert "<summary>Password: tap to show</summary>" in t and "pizza-1234" in t
    cookie = "lanstage_session=u_a"
    assert sorted(full.sources.asked_cards) == [("pizza", cookie), ("tournament", cookie)]
    assert full.sources.asked_lang == ["en", "en"]


async def test_the_screens_own_words_read_in_the_readers_language(full: Env) -> None:
    # #1604: "Food" is the Screen's built-in title for its food box, so a Finnish reader reads
    # Notify's word; a title the crew gave a box ("Cup standings") stays as written.
    header = {"id": "header", "role": "header", "order": [0], "claim": None, "widgets": []}
    food = {"widget": "food_status", "view": {"title": "Food"}}
    hero = {"id": "hero", "role": "hero", "order": [0], "claim": None, "widgets": [food]}
    full.sources.screen = {"zone": {"key": "main", "name": "Main hall"}, "regions": [header, hero]}
    speak(full, "ev-a", "fi")
    assert "Main hall · Ruoka" in text(await get(full, "/", "u_a"))
    speak(full, "ev-a", "en")
    assert "Main hall · Food" in text(await get(full, "/", "u_a"))


async def test_foods_claim_on_the_big_screen_reads_in_the_readers_language(full: Env) -> None:
    # #1604: what the Screen really sends while an order is on: Moments' pizza moment as the
    # hero's claim (template `pizza_placed`), its content the food box's view (screen's
    # food-view.ts, foodClaim), or Moments' own stage title where the box has no such order.
    header = {"id": "header", "role": "header", "order": [0], "claim": None, "widgets": []}
    for content in (
        {"title": "Food", "state": "placed", "seq": 1, "pizzeria_name": "Demo Pizzeria"},
        {"title": "On the way", "stage": "on_the_way", "seq": 1},
    ):
        claim = {"id": "ov_1", "template": "pizza_placed", "content": content, "steps": None}
        hero = {"id": "hero", "role": "hero", "order": [], "claim": claim, "widgets": []}
        full.sources.screen = {
            "zone": {"key": "main", "name": "Pääsali"},
            "regions": [header, hero],
        }
        speak(full, "ev-a", "fi")
        page = text(await get(full, "/", "u_a"))
        assert "Pääsali · Ruoka" in page
        assert "Pääsali · Food" not in page and "Pääsali · On the way" not in page
        speak(full, "ev-a", "en")
        assert "Pääsali · Food" in text(await get(full, "/", "u_a"))


async def test_for_you_asks_each_module_in_the_readers_language(full: Env) -> None:
    # #1604: the modules write their cards in the language Now speaks, the member's own.
    speak(full, "ev-a", "fi")
    r = await get(full, "/", "u_a")
    assert '<html lang="fi">' in text(r)
    assert full.sources.asked_lang == ["fi", "fi"]


async def test_for_you_is_hidden_when_nobody_has_anything_for_this_person(full: Env) -> None:
    full.sources.cards = {"pizza": [], "tournament": None}
    r = await get(full, "/", "u_a")
    assert "for-you" not in boxes(r) and "For you" not in text(r)


async def test_a_person_the_membership_seam_says_no_to_gets_no_for_you_and_no_password(
    full: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    # P11: today's seam is access.is_member; the fake says no.
    monkeypatch.setattr(front_door, "is_member", lambda user_id: False)
    r = await get(full, "/", "u_a")
    t = text(r)
    assert "for-you" not in boxes(r) and full.sources.asked_cards == []
    assert "pizza-1234" not in t and "The password is for members" in t


async def test_a_network_without_a_password_says_so_to_everyone(
    full: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    # A guest's venue info lists its public networks whole, the password field null when there
    # is none (contracts/tenants.md), so saying so tells a guest nothing more.
    for none in (None, ""):
        full.hub.wifi = [{"ssid": "demo-open", "password": none, "visibility": "public"}]
        guest = text(await get(full))
        member = text(await get(full, "/", "u_a"))
        with monkeypatch.context() as m:
            m.setattr(front_door, "is_member", lambda user_id: False)
            outsider = text(await get(full, "/", "u_a"))
        for who, t in (("guest", guest), ("member", member), ("outsider", outsider)):
            assert "demo-open" in t and "No password" in t, (who, none)
            assert "Sign in to see the password" not in t, (who, none)
            assert "The password is for members" not in t and "tap to show" not in t, (who, none)


def _quiet_venue(e: Env) -> None:
    e.hub.wifi = []
    e.sources.screen = None


SILENCE: dict[str, Any] = {
    "now": lambda e: e.hub.now.update(current=[]),
    "next": lambda e: e.hub.now.update(next=[]),
    "message": lambda e: e.hub.live.clear(),
    "pizza": lambda e: e.sources.orders.__setitem__(0, ORDER | {"state": "placed"}),
    "hot": lambda e: e.sources.__setattr__("surge", None),
    "venue": _quiet_venue,
}


@pytest.mark.parametrize("box", list(SILENCE))
async def test_each_box_is_there_with_something_to_say_and_gone_without(
    full: Env, box: str
) -> None:
    assert box in boxes(await get(full))
    SILENCE[box](full)
    shown = boxes(await get(full))
    assert box not in shown and len(shown) == 5


async def test_the_venue_box_keeps_the_row_that_has_something(full: Env) -> None:
    full.hub.wifi = []
    t = text(await get(full))
    assert "On the big screen" in t and "demo-guest" not in t
    full.hub.wifi, full.sources.screen = WIFI, None
    t = text(await get(full))
    assert "demo-guest" in t and "On the big screen" not in t


async def test_a_stale_or_closed_order_is_not_offered_and_the_soonest_open_one_is(
    full: Env,
) -> None:
    later = ORDER | {"id": "or_3", "closes_at": at(80)}
    full.sources.orders = [ORDER | {"id": "or_1", "stale": True}, later, ORDER]
    t = text(await get(full))
    assert 'href="/pizza/orders/or_2"' in t and "or_3" not in t and "or_1" not in t


@pytest.mark.parametrize(
    ("flag", "gone"),
    [
        ("agenda", ["now", "next"]),
        ("moments", ["message"]),
        ("pizza", ["pizza"]),
        ("games", ["hot"]),
    ],
)
async def test_a_module_switched_off_leaves_its_boxes_out_unread(
    full: Env, flag: str, gone: list[str]
) -> None:
    full.contexts["ev-a"]["flags"] = {f"{flag}.enabled": False}
    r = await get(full, "/", "u_a")
    assert r.status_code == 200 and not set(gone) & set(boxes(r))
    read = {
        "agenda": full.hub.asked_now,
        "moments": full.hub.asked_live,
        "pizza": full.sources.asked_orders,
        "games": full.sources.asked_surge,
    }[flag]
    assert read == []
    if flag == "pizza":
        assert ("pizza", "lanstage_session=u_a") not in full.sources.asked_cards


async def test_screen_and_tournament_switched_off_leave_their_parts_out(full: Env) -> None:
    full.contexts["ev-a"]["flags"] = {"screen.enabled": False, "tournament.enabled": False}
    t = text(await get(full, "/", "u_a"))
    assert "On the big screen" not in t and "Your match" not in t and "Your pizza" in t
    assert full.sources.asked_screen == []
    assert [m for m, _ in full.sources.asked_cards] == ["pizza"]


async def test_modules_that_do_not_answer_leave_their_boxes_out(full: Env) -> None:
    full.hub.now = None
    full.hub.live = None
    full.sources.orders = None
    full.sources.screen = None
    r = await get(full)
    assert r.status_code == 200 and boxes(r) == ["hot", "venue"]


async def test_nothing_to_say_at_all_says_so(env: Env) -> None:
    r = await get(env)
    assert boxes(r) == ["empty"] and "Nothing on right now" in text(r)


async def test_an_urgent_announcement_stays_pinned_on_top(full: Env) -> None:
    full.hub.live = [MESSAGE, {"level": "urgent", "title": "Leave by the east door"}]
    t = text(await get(full))
    assert 'role="alert"' in t
    assert t.index("Leave by the east door") < t.index('data-box="now"')
    # The urgent one is not the crew's latest message too.
    assert "Pizza is here!" in t


async def test_quiet_hours_say_until_when(full: Env) -> None:
    async with full.db.tenant("ev-a") as conn:
        await conn.execute(
            "INSERT INTO notify_quiet_hours (item_id, visibility, status, starts_at, ends_at)"
            " VALUES ('q1', 'public', 'scheduled', $1, $2)",
            NOW - timedelta(hours=1),
            NOW + timedelta(hours=14),
        )
    r = await get(full)
    assert boxes(r)[0] == "quiet" and "Quiet hours until 07:00" in text(r)


async def test_the_place_comes_from_the_screens_code_and_is_remembered(full: Env) -> None:
    r = await get(full, "/?zone=hall-b")
    assert full.sources.asked_screen == [("hall-b", None)]
    # The agenda reads the place the screen named (its first zone when the code named none).
    assert full.hub.now_zones == ["main"]
    assert "lanstage_zone=hall-b" in r.headers["set-cookie"]
    assert "Path=/" in r.headers["set-cookie"] and "SameSite=lax" in r.headers["set-cookie"]
    await get(full, "/", cookie="lanstage_zone=hall-b")
    assert full.sources.asked_screen[-1] == ("hall-b", "lanstage_zone=hall-b")


async def test_a_zone_key_the_agenda_does_not_take_reads_the_whole_event(full: Env) -> None:
    # Screen's zone keys may hold a hyphen, the agenda's not (contracts/agenda.md): asked with
    # one, the agenda would answer 400 and Now would lose its Now and Next.
    full.sources.screen = {**SCREEN, "zone": {"key": "main-hall", "name": "Hall"}}
    r = await get(full, "/?zone=main-hall")
    assert full.hub.now_zones == [None]
    assert boxes(r)[:2] == ["now", "next"]


async def test_without_a_place_the_screen_names_its_first_zone(full: Env) -> None:
    r = await get(full, "/?zone=Not%20a%20key")
    assert full.sources.asked_screen == [(None, None)] and "set-cookie" not in r.headers
    full.sources.screen = None  # Screen down: the agenda reads the whole event
    await get(full)
    assert full.hub.now_zones[-1] is None


async def test_an_unchanged_answer_is_a_304_and_a_change_a_new_page(full: Env) -> None:
    r = await get(full)
    tag = r.headers["etag"]
    assert r.headers["cache-control"] == "private, no-cache"
    assert f'data-etag="{tag}"' in r.text.replace("&quot;", '"')
    again = await get(full, **{"if-none-match": tag})
    assert again.status_code == 304 and again.content == b""
    full.hub.live = []
    changed = await get(full, **{"if-none-match": tag})
    assert changed.status_code == 200 and changed.headers["etag"] != tag


async def test_a_minute_later_an_item_running_is_still_a_304(full: Env) -> None:
    # The progress bar's minute is live.js's to move (data-start, data-end): in the tag it would
    # make every read a new page, and the swap close an opened Wi-Fi password.
    r = await get(full, "/", "u_a")
    assert 'value="30" aria-label="30 of 85 minutes"' in r.text
    full.clock[0] = NOW + timedelta(minutes=1)
    again = await get(full, "/", "u_a", **{"if-none-match": r.headers["etag"]})
    assert again.status_code == 304
    fresh = await get(full, "/", "u_a")
    assert fresh.headers["etag"] == r.headers["etag"] and 'value="31"' in fresh.text


async def test_the_page_reads_itself_again_with_its_script(full: Env) -> None:
    t = text(await get(full))
    assert '<script src="/notify/static/live.js" defer></script>' in t


async def test_mores_sheet_says_how_food_play_and_the_organiser_tools_stand(full: Env) -> None:
    t = text(await get(full, "/", "u_org", "notify.topics.write"))
    t = t.split('id="lanstage-hubmore"', 1)[1]  # the sheet, not the PC's top row
    food = re.search(r'data-hub="food">.*?</a>', t)
    play = re.search(r'data-hub="play">.*?</a>', t)
    crew = re.search(r'data-hub="organiser">.*?</a>', t)
    assert food and '<small class="lanstage-hubmore__state">Order open</small>' in food.group(0)
    assert play and '<small class="lanstage-hubmore__state">Match 18:40</small>' in play.group(0)
    assert crew and '<small class="lanstage-hubmore__state">Crew only</small>' in crew.group(0)


async def test_mores_sheet_says_nothing_beside_an_entry_with_nothing_to_say(full: Env) -> None:
    full.sources.orders = []
    full.sources.cards = {}
    t = text(await get(full, "/", "u_a"))
    assert "lanstage-hubmore__state" not in t


FIXTURES = Path(__file__).resolve().parent / "fixtures"
"""Now as drawn here, which theming's now-themes.browser.test.ts lays out in each demo theme:
rewrite them with LANSTAGE_WRITE_FIXTURES=1 when the views change."""


@pytest.mark.parametrize("lang", ["en", "fi"])
@pytest.mark.parametrize(("name", "user"), [("now-member.html", "u_a"), ("now-guest.html", None)])
async def test_the_fixtures_are_the_pages_as_drawn(
    full: Env, name: str, user: str | None, lang: str
) -> None:
    # The Finnish twin (#1601): theming's browser tests check both languages fit.
    if lang == "fi":
        speak(full, "ev-a", "fi")
        name = name.replace(".html", "-fi.html")
    r = await get(full, "/", user)
    found = re.search(r'<main class="lanstage-now"[^>]*>.*</main>', r.text)
    assert found is not None
    # Without the tag, which changes with every word of the page and is no part of its look.
    drawn = re.sub(r' data-etag="[^"]*"', "", found.group(0), count=1) + "\n"
    if os.environ.get("LANSTAGE_WRITE_FIXTURES") == "1":
        (FIXTURES / name).write_text(drawn, encoding="utf-8")
    assert (FIXTURES / name).read_text(encoding="utf-8") == drawn
