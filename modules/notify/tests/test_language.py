"""Finnish, part 1 (#1601; D15 A, drawings lang-390 and hubfi-390): the event's language for its
visitors' pages, each person's own choice under More, a guest's kept in the browser and a
member's with the person, and the coverage of Notify's texts."""

from __future__ import annotations

import re

import httpx
from conftest import Env, speak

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


async def test_anything_but_a_choice_is_refused(env: Env) -> None:
    r = await choose(env, "sv")
    assert r.status_code == 400
    assert "set-cookie" not in r.headers


async def test_every_english_text_has_a_finnish_one() -> None:
    """The coverage check (D16 A) for Notify's covered pages: a new English text cannot merge
    without its Finnish one. The pages not covered yet are listed in docs/i18n/README.md."""
    assert TEXTS.problems("fi") == []
