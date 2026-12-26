"""Finnish, part 1 (#1601; D15 A, drawings lang-390 and hubfi-390): the event's language for its
visitors' pages, each person's own choice under More, a guest's kept in the browser and a
member's with the person, and the coverage of Notify's texts."""

from __future__ import annotations

import os
import re
from pathlib import Path

import httpx
import pytest
from conftest import Env, speak
from topics import reminder, schedule

from lanstage_notify.language import TEXTS


async def page(env: Env, path: str, headers: dict[str, str] | None = None) -> httpx.Response:
    async with env.client() as c:
        return await c.get(path, headers=headers or {})


async def choose(env: Env, value: str, headers: dict[str, str] | None = None) -> httpx.Response:
    async with env.client() as c:
        return await c.post("/language", data={"language": value}, headers=headers or {})


async def stored(env: Env, user: str) -> object:
    async with env.db.tenant("ev-a") as conn:
        return await conn.fetchval("SELECT language FROM notify_people WHERE user_id = $1", user)


async def test_the_events_language_is_its_pages_language(env: Env) -> None:
    english = await page(env, "/language")
    assert english.text.startswith('<!doctype html><html lang="en">')
    assert '<h1 class="lanstage-language__title">Language</h1>' in english.text
    speak(env, "ev-a", "fi")
    finnish = await page(env, "/language")
    assert finnish.text.startswith('<!doctype html><html lang="fi">')
    assert '<h1 class="lanstage-language__title">Kieli</h1>' in finnish.text
    assert "Seuraa tapahtumaa" in finnish.text
    # The menu speaks it too, and marks Language under More.
    assert "<span>Lisää</span>" in finnish.text
    assert 'aria-current="page" data-hub="language"' in finnish.text


async def test_the_page_offers_the_three_choices_as_drawn(env: Env) -> None:
    speak(env, "ev-a", "fi")
    html = (await page(env, "/language", {"cookie": "lanstage_lang=en"})).text
    options = re.findall(r'<input type="radio" name="language" value="(\w+)"( checked)?', html)
    assert options == [("follow", ""), ("fi", ""), ("en", " checked")]
    # Each language names itself; following the event says which one that is now.
    assert ">Suomi<" in html and ">English<" in html
    assert "Finnish, at Demo Event" in html


async def test_a_guests_choice_is_kept_in_the_browser(env: Env) -> None:
    speak(env, "ev-a", "fi")
    r = await choose(env, "en")
    assert r.status_code == 303
    assert r.headers["location"] == "/notify/language?saved=1"
    cookie = r.headers["set-cookie"]
    assert cookie.startswith("lanstage_lang=en;")
    assert "Path=/" in cookie and "SameSite=lax" in cookie and "Max-Age=" in cookie
    html = (await page(env, "/language?saved=1", {"cookie": "lanstage_lang=en"})).text
    assert '<html lang="en">' in html
    assert "Saved. The event&#x27;s pages now speak English to you." in html
    now = (await page(env, "/", {"cookie": "lanstage_lang=en"})).text
    assert '<html lang="en">' in now and "<span>More</span>" in now


async def test_a_members_choice_is_kept_with_the_person(env: Env) -> None:
    anni = env.rights.sign_in("anni")
    r = await choose(env, "fi", anni)
    assert r.status_code == 303
    assert await stored(env, "anni") == "fi"
    # Another phone, no cookie: still Finnish, while the event speaks English.
    html = (await page(env, "/", anni)).text
    assert '<html lang="fi">' in html and "<span>Lisää</span>" in html
    # A guest on the same event reads the event's language.
    assert '<html lang="en">' in (await page(env, "/")).text


async def test_following_the_event_again_forgets_the_choice(env: Env) -> None:
    anni = env.rights.sign_in("anni")
    await choose(env, "fi", anni)
    r = await choose(env, "follow", anni)
    assert r.status_code == 303
    assert r.headers["set-cookie"].startswith('lanstage_lang="";')
    assert await stored(env, "anni") is None
    assert '<html lang="en">' in (await page(env, "/", anni)).text


async def test_a_stored_choice_wins_over_the_browsers(env: Env) -> None:
    anni = env.rights.sign_in("anni")
    await choose(env, "fi", anni)
    headers = {"cookie": f"{anni['cookie']}; lanstage_lang=en"}
    assert '<html lang="fi">' in (await page(env, "/", headers)).text


async def test_an_archived_events_choice_is_kept_in_the_browser_only(env: Env) -> None:
    # #1604: the event is read-only, so nothing is stored, but the browser still keeps the choice.
    anni = env.rights.sign_in("anni")
    env.contexts["ev-a"]["status"] = "archived"
    r = await choose(env, "fi", anni)
    assert r.status_code == 303
    assert r.headers["location"] == "/notify/language?saved=1"
    assert r.headers["set-cookie"].startswith("lanstage_lang=fi;")
    assert await stored(env, "anni") is None


async def test_an_archived_events_member_changes_their_choice_in_the_browser(env: Env) -> None:
    # Nothing is stored on an archived event, so the stored choice must not win back the browser.
    anni = env.rights.sign_in("anni")
    await choose(env, "fi", anni)
    env.contexts["ev-a"]["status"] = "archived"
    r = await choose(env, "en", anni)
    assert r.headers["set-cookie"].startswith("lanstage_lang=en;")
    saved = await page(env, "/language?saved=1", {"cookie": f"{anni['cookie']}; lanstage_lang=en"})
    assert '<html lang="en">' in saved.text
    assert "set-cookie" not in saved.headers


async def test_a_stored_choice_reaches_the_browser(env: Env) -> None:
    # #1604: Food's and the other modules' pages read only the cookie, so a second device learns
    # the member's choice from Notify's first answer.
    anni = env.rights.sign_in("anni")
    await choose(env, "fi", anni)
    first = await page(env, "/", anni)
    assert first.headers["set-cookie"].startswith("lanstage_lang=fi;")
    assert "Path=/" in first.headers["set-cookie"]
    again = await page(env, "/", {"cookie": f"{anni['cookie']}; lanstage_lang=fi"})
    assert "set-cookie" not in again.headers
    # A guest's own cookie is never touched.
    assert "set-cookie" not in (await page(env, "/", {"cookie": "lanstage_lang=en"})).headers


async def test_anything_but_a_choice_is_refused(env: Env) -> None:
    r = await choose(env, "sv")
    assert r.status_code == 400
    assert "set-cookie" not in r.headers


async def test_every_english_text_has_a_finnish_one() -> None:
    """The coverage check (D16 A) for Notify's covered pages: a new English text cannot merge
    without its Finnish one. The pages not covered yet are listed in docs/i18n/README.md."""
    assert TEXTS.problems("fi") == []


async def note_as(env: Env, headers: dict[str, str]) -> dict[str, object]:
    async with env.client() as c:
        [found] = (await c.get("/api/notify/inbox", headers=headers)).json()["notifications"]
        one = await c.get(f"/api/notify/notifications/{found['id']}", headers=headers)
    assert one.json() == found
    result: dict[str, object] = found
    return result


async def test_a_push_comes_in_the_members_language(env: Env) -> None:
    """The worker shows a push from its details, read with the browser's cookies (sw.js): a
    member who chose Finnish reads the trigger's Finnish words, anyone else the event's."""
    await env.register(schedule())
    env.contexts["ev-a"]["time_zone"] = "Europe/Helsinki"
    anni, pena = env.rights.sign_in("anni"), env.rights.sign_in("pena")
    await choose(env, "fi", anni)
    await env.emit("ev-a", "agenda.reminder.triggered", reminder())
    fi = await note_as(env, anni)
    assert (fi["title"], fi["body"]) == ("Dinner klo 20.00", "Alkaa 10 min päästä")
    en = await note_as(env, pena)
    assert (en["title"], en["body"]) == ("Dinner at 20:00", "Starts in 10 min")
    # The event speaks Finnish: so does everyone who chose nothing, and the bell page.
    speak(env, "ev-a", "fi")
    assert (await note_as(env, pena))["title"] == "Dinner klo 20.00"
    assert "Dinner klo 20.00" in (await page(env, "/news", pena)).text


async def test_a_trigger_without_finnish_reads_as_written(env: Env) -> None:
    registration = schedule()
    for trigger in registration["triggers"]:
        trigger.pop("fi", None)
    await env.register(registration)
    speak(env, "ev-a", "fi")
    await env.emit("ev-a", "agenda.reminder.triggered", reminder())
    note = await note_as(env, env.rights.sign_in("anni"))
    assert str(note["title"]).startswith("Dinner at ")


async def test_a_registration_with_half_a_translation_is_refused(env: Env) -> None:
    registration = schedule()
    registration["triggers"][0]["fi"] = {"title": "Vain otsikko"}
    r = await env.register(registration)
    assert r.status_code == 400
    assert "triggers[0].fi" in r.text


async def test_the_members_language_is_theirs_to_read_and_set(env: Env) -> None:
    anni = env.rights.sign_in("anni")
    async with env.client() as c:
        assert (await c.get("/api/notify/me", headers=anni)).json()["language"] is None
        r = await c.patch("/api/notify/me", json={"language": "fi"}, headers=anni)
        assert r.json()["language"] == "fi"
        refused = await c.patch("/api/notify/me", json={"language": "sv"}, headers=anni)
        assert refused.status_code == 400
        export = (await c.get("/api/notify/me/export", headers=anni)).json()
    assert export["me"]["language"] == "fi"
    assert await stored(env, "anni") == "fi"


FIXTURES = Path(__file__).resolve().parent / "fixtures"
"""The Language page as drawn here, which theming's app-themes.browser.test.ts lays out in each
demo theme: rewrite them with LANSTAGE_WRITE_FIXTURES=1 when the view changes."""


@pytest.mark.parametrize(("lang", "name"), [("en", "language.html"), ("fi", "language-fi.html")])
async def test_the_fixtures_are_the_language_page_as_drawn(env: Env, lang: str, name: str) -> None:
    speak(env, "ev-a", lang)
    # Just saved: the notice is on the page too, so the fit checks see every part of it.
    found = re.search(
        r'<main class="lanstage-language">.*</main>', (await page(env, "/language?saved=1")).text
    )
    assert found is not None
    drawn = found.group(0) + "\n"
    if os.environ.get("LANSTAGE_WRITE_FIXTURES") == "1":
        (FIXTURES / name).write_text(drawn, encoding="utf-8")
    assert (FIXTURES / name).read_text(encoding="utf-8") == drawn
