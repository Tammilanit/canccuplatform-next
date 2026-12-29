"""The sign-in page visitors meet, in their language (#1655): the person's own choice when the
browser holds one (the kit's `lanstage_lang` cookie), else the event's language when the page is
reached on an event's hostname, else English. Organiser pages stay English."""

from __future__ import annotations

import html
import re
from datetime import timedelta
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from conftest import SIGNIN_HOST, SUPERADMIN_HOST, World
from lanstage_kit import TenantResolver
from lanstage_kit.tenant import tenant_scope

from lanstage_admin.auth import IDLE
from lanstage_admin.sign_in_words import TEXTS

FINNISH_EVENT = "admin.example.test"  # tenant demo
ENGLISH_EVENT = "other.example.test"  # tenant other
NO_EVENT = "nowhere.example.test"


async def event_language(world: World, tenant: str, language: str) -> None:
    with tenant_scope(tenant):
        await world.service.store.put_settings("admin", 0, {"language": language})


@pytest.fixture
async def finnish(world: World) -> World:
    """The demo event in Finnish, the other event in English (as admin's setting holds it)."""
    await event_language(world, "demo", "fi")
    await event_language(world, "other", "en")
    return world


async def get(
    world: World,
    host: str,
    path: str = "/admin/sign-in",
    *,
    params: dict[str, str] | None = None,
    cookies: dict[str, str] | None = None,
) -> httpx.Response:
    browser = httpx.AsyncClient(
        transport=world.client._transport, base_url=f"https://{host}", cookies=cookies
    )
    return await browser.get(path, headers={"host": host}, params=params)


def lang_of(page: httpx.Response) -> str:
    found = re.search(r'<html lang="([^"]*)"', page.text)
    assert found, page.text[:200]
    return found.group(1)


def test_every_english_text_has_its_finnish_one() -> None:
    assert TEXTS.problems("fi") == []


async def test_reached_from_a_finnish_event_the_page_is_finnish(finnish: World) -> None:
    page = await get(finnish, FINNISH_EVENT)
    text = html.unescape(page.text)
    assert page.status_code == 200 and lang_of(page) == "fi"
    assert "<title>Kirjaudu · Demo Event</title>" in text
    assert "Järjestäjät ja tiimi" in text and "Kirjaudu hoitamaan tapahtumaa" in text
    assert "Jatka Discordilla" in text and "Continue with Discord" not in text
    assert "Sign in to run the event" not in text
    # The kit's words on the same page follow it: the poster's state and the Privacy tag.
    assert "Tietosuoja" in text and "Käynnissä" in text


async def test_reached_from_an_english_event_the_page_is_english(finnish: World) -> None:
    page = await get(finnish, ENGLISH_EVENT)
    assert lang_of(page) == "en"
    assert "Sign in to run the event" in page.text and "Continue with Discord" in page.text
    assert "Jatka Discordilla" not in page.text


async def test_with_no_event_the_page_is_english(finnish: World) -> None:
    page = await get(finnish, NO_EVENT)
    assert page.status_code == 200 and lang_of(page) == "en"
    assert "Continue with Discord" in page.text


async def test_the_browsers_own_choice_comes_before_the_events(finnish: World) -> None:
    fi = await get(finnish, ENGLISH_EVENT, cookies={"lanstage_lang": "fi"})
    assert lang_of(fi) == "fi" and "Jatka Discordilla" in fi.text
    en = await get(finnish, FINNISH_EVENT, cookies={"lanstage_lang": "en"})
    assert lang_of(en) == "en" and "Continue with Discord" in en.text
    nowhere = await get(finnish, NO_EVENT, cookies={"lanstage_lang": "fi"})
    assert lang_of(nowhere) == "fi" and "Jatka Discordilla" in nowhere.text


async def test_an_archived_event_looks_back_in_finnish(finnish: World) -> None:
    finnish.event["status"] = "archived"
    text = html.unescape((await get(finnish, FINNISH_EVENT)).text)
    assert "Kirjaudu katsomaan" in text and "Tapahtuma on päättynyt." in text
    assert "Ei vielä roolia?" not in text


async def test_not_set_up_says_so_in_finnish(finnish: World) -> None:
    finnish.auth.discord = None
    text = html.unescape((await get(finnish, FINNISH_EVENT)).text)
    assert "Kirjautuminen ei ole vielä päällä" in text and "Tarkista uudelleen" in text
    assert "Discord-kirjautumista ei ole otettu käyttöön" in text


async def test_a_cancelled_sign_in_says_so_in_finnish(finnish: World) -> None:
    page = await get(finnish, FINNISH_EVENT, params={"next": "/notify/?signin=cancelled"})
    text = html.unescape(page.text)
    assert "Kirjautuminen jäi kesken" in text
    assert "Discord suljettiin ennen kuin se hyväksyi kirjautumisen. Mitään ei muutettu." in text
    assert "Yritä uudelleen Discordilla" in text
    assert '<input type=hidden name=next value="/notify/">' in text


async def test_a_refused_callback_says_why_in_finnish(finnish: World) -> None:
    page = await get(
        finnish, FINNISH_EVENT, "/admin/sign-in/callback", params={"code": "x", "state": "nope"}
    )
    text = html.unescape(page.text)
    assert page.status_code == 400 and lang_of(page) == "fi"
    assert "Kirjautuminen jäi kesken" in text
    assert "Tämä kirjautumislinkki on tuntematon tai vanhentunut. Aloita alusta." in text
    assert "unknown or expired" not in text


async def test_a_refused_callback_stays_english_on_an_english_event(finnish: World) -> None:
    page = await get(
        finnish, ENGLISH_EVENT, "/admin/sign-in/callback", params={"code": "x", "state": "nope"}
    )
    assert page.status_code == 400 and lang_of(page) == "en"
    assert "Sign-in didn't finish" in html.unescape(page.text)
    assert "this sign-in link is unknown or expired; start again" in page.text


async def test_no_role_yet_in_finnish(finnish: World) -> None:
    await finnish.sign_in("2002", "Aino")
    page = await finnish.client.get("/admin/sign-in")
    text = html.unescape(page.text)
    assert lang_of(page) == "fi" and "Ei vielä roolia" in text
    assert "Olet kirjautunut nimellä Aino, mutta sinulla ei ole vielä roolia tapahtumassa" in text
    assert "Kirjaudu toisella tilillä" in text and "data-lanstage-no-role" in text


async def test_signed_out_in_finnish(finnish: World) -> None:
    await finnish.sign_in("2002", "Aino")
    finnish.clock[0] += IDLE + timedelta(minutes=1)
    page = await finnish.client.get("/admin/sign-in", params={"next": "/notify/"})
    text = html.unescape(page.text)
    assert lang_of(page) == "fi" and "Sinut kirjattiin ulos" in text
    assert 'href="/admin/sign-in?next=%2Fnotify%2F">Kirjaudu uudelleen</a>' in text


async def test_a_language_or_event_in_the_address_changes_nothing(finnish: World) -> None:
    """Only the browser's own cookie and the hostname's event choose; the address names
    neither, so `?lang=` and `?event=` are not read, and never written to the page."""
    page = await get(finnish, ENGLISH_EVENT, params={"lang": "fi", "event": "demo"})
    assert lang_of(page) == "en" and "Continue with Discord" in page.text
    assert "demo" not in page.text.lower().replace("demo event", "")


async def test_nothing_from_the_address_or_cookie_reaches_the_page_unescaped(
    finnish: World,
) -> None:
    script = '"><script>alert(1)</script>'
    page = await get(
        finnish,
        FINNISH_EVENT,
        params={"lang": script, "next": f"/notify/?x={script}"},
        cookies={"lanstage_lang": script},
    )
    # A cookie that is no language falls back to the event's.
    assert lang_of(page) == "fi"
    assert "<script>alert(1)</script>" not in page.text
    # The return path is checked as before and kept escaped in the form.
    hidden = re.search(r"<input type=hidden name=next value=\"([^\"]*)\">", page.text)
    assert hidden is not None and "<" not in hidden.group(1)


async def test_the_flow_comes_back_to_the_finnish_page_signed_in(finnish: World) -> None:
    """The Finnish page posts the same form: sign-in itself works as before."""
    start = await finnish.client.post("/admin/sign-in", data={"next": "/notify/"})
    assert start.status_code == 303
    query = parse_qs(urlsplit(start.headers["location"]).query)
    assert "state" in query


async def test_the_offline_page_says_this_device_in_the_visitors_language(finnish: World) -> None:
    """#1698: a PC reads the offline page too, so it names the device, not a phone; it follows
    the sign-in page's language rule, as the service worker fetches it with the browser's cookie."""
    en = html.unescape((await get(finnish, ENGLISH_EVENT, "/admin/offline")).text)
    assert "This device has no connection, so the page can't load." in en
    assert "phone" not in en.lower()
    fi_page = await get(finnish, FINNISH_EVENT, "/admin/offline")
    fi = html.unescape(fi_page.text)
    assert lang_of(fi_page) == "fi"
    assert "Tällä laitteella ei ole yhteyttä, joten sivu ei lataudu." in fi
    assert "Yritä uudelleen" in fi and "Try again" not in fi
    chosen = await get(finnish, FINNISH_EVENT, "/admin/offline", cookies={"lanstage_lang": "en"})
    assert lang_of(chosen) == "en" and "This device has no connection" in chosen.text


async def test_with_no_event_the_page_links_no_event_look(world: World) -> None:
    # A hostname no event claims answers 404 for the event's tokens (contracts/theming.md, The
    # current tokens, for pages): its front doors link none and wear ui.css's own (#1713). An
    # event's hostname still links them.
    for page in (await get(world, NO_EVENT), await get(world, NO_EVENT, "/admin/first-run")):
        assert "/theming/current/" not in page.text, page.url
    assert "/theming/current/admin-tokens.css" in (await get(world, FINNISH_EVENT)).text


@pytest.mark.parametrize("outage", ["timeout", "503"])
async def test_a_tenants_outage_keeps_the_event_look(world: World, outage: str) -> None:
    # A blip of the tenants module is not "no event" (#1716): the event's front doors keep
    # linking its tokens, which theming can still serve from its own cache, rather than wearing
    # ui.css's colours until the resolver's 30 s cache of the failed read ends.
    def down(request: httpx.Request) -> httpx.Response:
        if outage == "timeout":
            raise httpx.ReadTimeout("tenants is slow", request=request)
        return httpx.Response(503, json={"error": {"code": "unavailable", "message": "x"}})

    app = world.internal._transport.app  # type: ignore[attr-defined]
    app.state.tenants = TenantResolver(
        "http://tenants",
        platform_hosts=[SIGNIN_HOST, SUPERADMIN_HOST],
        http=httpx.AsyncClient(transport=httpx.MockTransport(down)),
    )
    for path in ("/admin/sign-in", "/admin/first-run"):
        page = await get(world, FINNISH_EVENT, path)
        assert "/theming/current/admin-tokens.css" in page.text, path
    # The superadmin's hostname is the platform's whatever tenants says: still no event look.
    assert "/theming/current/" not in (await get(world, SUPERADMIN_HOST)).text
