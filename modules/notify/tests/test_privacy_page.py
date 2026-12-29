"""Privacy at a PC's width (#1708; drawings priv-1280 and priv-390, docs/briefs/step-14-hardening/
layout-priv-*.png): a title, one line under it and three cards, without the event's poster
beside them: signing in and checking in, what comes from Discord with a heading for each part,
and what this browser has given us. Every sentence of the page before it is still there, word
for word, in English and in Finnish (fixtures/privacy-texts.json holds them as they were)."""

from __future__ import annotations

import html
import json
import os
import re
from pathlib import Path

import httpx
import pytest
from conftest import Env, speak

FIXTURES = Path(__file__).resolve().parent / "fixtures"
TODAY: dict[str, list[str]] = json.loads((FIXTURES / "privacy-texts.json").read_text("utf-8"))
HEADINGS = {
    "en": ["Counts", "Names", "Messages", "Photos"],
    "fi": ["Määrät", "Nimet", "Viestit", "Kuvat"],
}
LEAD = {
    "en": "What the event keeps about you, and for how long.",
    "fi": "Mitä tapahtuma säilyttää sinusta ja kuinka kauan.",
}


async def _privacy(env: Env, lang: str) -> httpx.Response:
    if lang == "fi":
        speak(env, "ev-a", "fi")
    async with env.client() as c:
        return await c.get("/privacy")


def _words(page: str) -> str:
    """The page as a reader sees its words: no tags, one space between words."""
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", page)))


def _main(page: str) -> str:
    found = re.search(r'<main class="lanstage-privacy">.*</main>', page, re.S)
    assert found is not None, "Privacy's own <main>"
    return found.group(0)


@pytest.mark.parametrize("lang", ["en", "fi"])
async def test_every_privacy_sentence_of_today_is_still_on_the_page(env: Env, lang: str) -> None:
    r = await _privacy(env, lang)
    assert r.status_code == 200
    words = _words(_main(r.text))
    for text in TODAY[lang]:
        # The topics this browser's alerts are on for are filled in by privacy.js.
        for part in text.split("{topics}"):
            assert re.sub(r"\s+", " ", part).strip() in words, part


@pytest.mark.parametrize("lang", ["en", "fi"])
async def test_the_first_word_of_each_discord_part_is_its_heading(env: Env, lang: str) -> None:
    main = _main((await _privacy(env, lang)).text)
    discord = main.split('id="privacy-discord"', 1)[1].split("</section>", 1)[0]
    found = re.findall(r"<h3[^>]*>([^<]*)</h3>\s*<p>([^<]*)</p>", discord)
    assert [h for h, _ in found] == HEADINGS[lang]
    # The paragraph is today's text after its first word, which no longer leads it in bold.
    texts = TODAY[lang][5:9]
    assert [html.unescape(p) for _, p in found] == texts
    assert "<b>" not in discord


@pytest.mark.parametrize("lang", ["en", "fi"])
async def test_a_title_a_line_and_three_cards_without_the_event_panel(env: Env, lang: str) -> None:
    page = (await _privacy(env, lang)).text
    # No poster: the hub's menu names the event (#1555), as on Play and Language.
    assert "lanstage-front" not in page and "lanstage-poster" not in page
    main = _main(page)
    title = TODAY[lang][0]
    assert re.search(rf'<h1 class="lanstage-privacy__title">{title}</h1>\s*<p ', main)
    assert LEAD[lang] in html.unescape(main)
    cards = re.findall(r'<section class="lanstage-card lanstage-privacy__card[^"]*"', main)
    assert len(cards) == 3
    # In this order, which a phone keeps in one column: signing in beside checking in, then
    # Discord, then this browser with Delete it all.
    sign_in, check_in = TODAY[lang][1], TODAY[lang][2]
    order = [
        html.escape(sign_in, quote=True),
        html.escape(check_in, quote=True),
        'id="privacy-discord"',
        "data-browser-privacy",
        "data-browser-delete",
    ]
    at = [main.index(o) for o in order]
    assert at == sorted(at)
    pair = re.search(r'<section class="[^"]*lanstage-privacy__card--pair".*?</section>', main, re.S)
    assert pair is not None
    assert pair.group(0).count('<div class="lanstage-privacy__part">') == 2
    assert pair.group(0).count("<h2") == 2


@pytest.mark.parametrize(
    ("lang", "words"),
    [("en", ["Signing in", "Checking in"]), ("fi", ["Kirjautuminen", "Paikalle ilmoittautuminen"])],
)
async def test_signing_in_and_checking_in_have_headings(
    env: Env, lang: str, words: list[str]
) -> None:
    main = _main((await _privacy(env, lang)).text)
    assert re.findall(r"<h2[^>]*>([^<]*)</h2>", main)[:2] == words


@pytest.mark.parametrize("lang", ["en", "fi"])
async def test_the_way_back_opens_more_from_the_keyboard(env: Env, lang: str) -> None:
    page = (await _privacy(env, lang)).text
    more = "More" if lang == "en" else "Lisää"
    # A button, so a keyboard reaches it; the hub's sheet opens without a script (popover).
    back = re.search(
        r'<button class="lanstage-privacy__back" type="button" popovertarget="lanstage-hubmore">'
        r"(.*?)</button>",
        page,
        re.S,
    )
    assert back is not None and _words(back.group(1)).strip() == more
    assert 'id="lanstage-hubmore"' in page


async def test_this_browser_s_part_keeps_what_privacy_js_needs(env: Env) -> None:
    """privacy.js shows the part and fills in alerts on or off, as before (#1559)."""
    main = _main((await _privacy(env, "en")).text)
    part = re.search(r'<section class="[^"]*lanstage-browserdata".*?</section>', main, re.S)
    assert part is not None
    for hook in (
        "data-browser-privacy hidden",
        "data-browser-none>",
        "data-browser-some hidden",
        "data-browser-topics",
        "data-browser-delete",
        "data-browser-done hidden",
    ):
        assert hook in part.group(0), hook
    assert '<script src="/notify/static/privacy.js" defer></script>' in main


@pytest.mark.parametrize("lang", ["en", "fi"])
async def test_the_page_fixture_is_the_page_as_drawn(env: Env, lang: str) -> None:
    """theming's notify-layout.browser.test.ts lays it out at 390 and 1280 px: rewrite it with
    LANSTAGE_WRITE_FIXTURES=1 when the view changes."""
    name = "privacy-page-fi.html" if lang == "fi" else "privacy-page.html"
    drawn = _main((await _privacy(env, lang)).text) + "\n"
    if os.environ.get("LANSTAGE_WRITE_FIXTURES") == "1":
        (FIXTURES / name).write_text(drawn, encoding="utf-8")
    assert (FIXTURES / name).read_text(encoding="utf-8") == drawn
