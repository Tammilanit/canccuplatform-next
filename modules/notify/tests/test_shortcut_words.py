"""A web page, not an app (#1582; the product owner, 2026-12-25): no text a visitor reads on the
hub's pages, its closed notices, the bell page or Privacy calls the hub an app. It is a shortcut
to the event's web page. Only the browser's own menu names ("Install app") and the sentence that
says what it is not ("not an app from a store") may use the word."""

from __future__ import annotations

import html as htmllib
import json
import re
from pathlib import Path
from typing import Any

import pytest
from conftest import Env

PAGES = ["/", "/schedule", "/news", "/app", "/app?for=alerts", "/privacy", "/play"]
# The event as each closed notice and the ended or switched-off page shows it.
STATES: dict[str, dict[str, Any]] = {
    "open": {},
    "sign_in": {"info_page_mode": "sign_in"},
    "venue_only": {"info_page_mode": "venue_only"},
    "archived": {"status": "archived"},
    "draft": {"status": "draft"},
    "notify_off": {"flags": {"notify.enabled": False}},
}
ALLOWED = ("install app", "not an app from a store")
APP = re.compile(r"\bapps?\b", re.I)
READ = re.compile(r'\s(?:aria-label|title|alt|placeholder)="([^"]*)"')


def visitor_text(page: str) -> str:
    """What a visitor reads: every text, shown or drawn hidden for a script to show, and the
    attributes a screen reader or a tooltip says. Scripts and styles are not text."""
    page = re.sub(r"<(script|style)\b.*?</\1>|<!--.*?-->", " ", page, flags=re.S | re.I)
    said = " ".join(READ.findall(page))
    return htmllib.unescape(re.sub(r"<[^>]+>", " ", page) + " " + said)


def calls_it_an_app(text: str) -> list[str]:
    lowered = text.lower()
    for allowed in ALLOWED:
        lowered = lowered.replace(allowed, "")
    return [lowered[max(0, m.start() - 40) : m.end() + 20] for m in APP.finditer(lowered)]


def test_the_check_catches_the_word() -> None:
    assert calls_it_an_app("<p>Get the <b>app</b></p>") != []
    assert calls_it_an_app(visitor_text('<a aria-label="Apps">x</a>')) != []
    assert calls_it_an_app("Choose Install app. This is not an app from a store.") == []
    assert calls_it_an_app(visitor_text("<script>const app = 1</script>happy")) == []


@pytest.mark.parametrize("state", list(STATES))
async def test_no_page_calls_the_hub_an_app(env: Env, state: str) -> None:
    ctx = env.contexts["ev-a"]
    for key, value in STATES[state].items():
        if key == "flags":
            ctx["flags"].update(value)
        else:
            ctx[key] = value  # type: ignore[literal-required]
    async with env.client() as c:
        for path in PAGES:
            # A member too, for the parts only a signed-in person sees (Sign out, For you).
            for headers in ({}, env.rights.sign_in("u_member")):
                r = await c.get(path, headers=headers)
                found = calls_it_an_app(visitor_text(r.text))
                assert found == [], (state, path, bool(headers), found)


HUB_BAR = Path(__file__).resolve().parents[3] / "packages/ui/src/hub-bar.json"


def test_the_hub_s_menu_offers_a_shortcut_in_each_language() -> None:
    entries = json.loads(HUB_BAR.read_text(encoding="utf-8"))
    labels = [e["label"] for part in ("tabs", "more") for e in entries[part]]
    labels.append(entries["bell"]["label"])
    for label in labels:
        assert calls_it_an_app(label["en"]) == [], label
        assert "sovellu" not in label["fi"].lower(), label
    shortcut = next(e for e in entries["more"] if e["href"] == "/notify/app")
    assert shortcut["label"] == {"en": "Add a shortcut", "fi": "Lisää pikakuvake"}
