"""The item and template forms' screen zone is a picker of the event's zones by name (#1698), read
from Screen's internal zone list (contracts/screen.md, Internal); a saved zone that no longer
exists stays shown as such, and the form still works when Screen does not answer."""

from __future__ import annotations

import html

import httpx
from conftest import Env
from lanstage_kit import ServiceIdentity
from lanstage_kit.tenant import tenant_scope
from test_items import add

from lanstage_agenda.zones import ScreenZones

ZONES = [("cafe", "Café"), ("main", "Main hall")]


async def zones() -> list[tuple[str, str]]:
    return ZONES


async def silent() -> None:
    return None


def picker(page: str) -> str:
    start = page.index('<select class="lanstage-input" name=zone>')
    return html.unescape(page[start : page.index("</select>", start)])


async def test_a_new_item_picks_its_zone_by_name(env: Env) -> None:
    env.deps.zones = zones
    h = env.writer()
    async with env.client() as c:
        page = (await c.get("/items/new", headers=h)).text
        form = {"title": "Quiz", "kind": "activity", "starts": "2026-11-20T20:00", "zone": "cafe"}
        form["visibility"] = "public"
        saved = await c.post("/items/new", data=form, headers=h)
        (item,) = (await c.get("/api/agenda/items", headers=h)).json()["items"]
    assert picker(page) == (
        '<select class="lanstage-input" name=zone><option value="" selected>Every screen</option>'
        '<option value="cafe">Café</option><option value="main">Main hall</option>'
    )
    assert "Screen zone" in page and "pattern=" not in page.split("name=zone")[1][:40]
    assert saved.status_code == 303 and item["zone"] == "cafe"


async def test_a_saved_zone_that_is_gone_stays_shown_as_such(env: Env) -> None:
    env.deps.zones = zones
    h = env.writer()
    async with env.client() as c:
        item = await add(c, h, zone="stage")
        kept = await add(c, h, title="Dinner", zone="main")
        gone = picker((await c.get(f"/items/{item['id']}/edit", headers=h)).text)
        named = picker((await c.get(f"/items/{kept['id']}/edit", headers=h)).text)
    assert '<option value="stage" selected>stage, no longer a zone</option>' in gone
    assert '<option value="main" selected>Main hall</option>' in named


async def test_without_screens_answer_the_form_keeps_the_saved_zone(env: Env) -> None:
    env.deps.zones = silent
    h = env.writer()
    async with env.client() as c:
        item = await add(c, h, zone="main")
        page = (await c.get(f"/items/{item['id']}/edit", headers=h)).text
    shown = picker(page)
    assert '<option value="">Every screen</option>' in shown
    assert '<option value="main" selected>main</option>' in shown
    assert "The zones can't be read just now; the item keeps the one it has." in html.unescape(page)


async def test_a_zone_whose_key_the_agenda_cannot_store_is_not_offered(env: Env) -> None:
    """Screen's zone keys may hold a hyphen; the agenda's may not, so such a zone would only
    come back as a refused save."""

    async def with_hyphen() -> list[tuple[str, str]]:
        return [("cafe", "Café"), ("main-hall", "Main hall")]

    env.deps.zones = with_hyphen
    h = env.writer()
    async with env.client() as c:
        item_page = (await c.get("/items/new", headers=h)).text
        template_page = (await c.get("/templates/new", headers=h)).text
    for page in (item_page, template_page):
        assert '<option value="cafe">Café</option>' in picker(page)
        assert "main-hall" not in picker(page) and "Main hall" not in picker(page)


async def test_a_template_picks_its_zone_too(env: Env) -> None:
    env.deps.zones = zones
    async with env.client() as c:
        page = (await c.get("/templates/new", headers=env.writer())).text
    assert '<option value="main">Main hall</option>' in picker(page)


async def test_screens_zone_list_is_read_as_agendas_service() -> None:
    seen: list[httpx.Request] = []

    def screen(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        body = {"zones": [{"key": "cafe", "name": "Café"}, {"key": "main", "name": "Main hall"}]}
        return httpx.Response(200, json=body)

    http = httpx.AsyncClient(transport=httpx.MockTransport(screen))
    identity = ServiceIdentity("agenda", b"k" * 32)
    read = ScreenZones("http://screen:8080/", http, identity)
    with tenant_scope("ev-a"):
        assert await read() == ZONES
    assert str(seen[0].url) == "http://screen:8080/internal/screen/zones?tenant_id=ev-a"
    assert seen[0].headers["x-lanstage-service"].startswith("v1.agenda.screen.")
    down = ScreenZones(
        "http://screen:8080",
        httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(503))),
        identity,
    )
    with tenant_scope("ev-a"):
        assert await down() is None
    assert await read() is None  # no event in scope: nothing to ask for
