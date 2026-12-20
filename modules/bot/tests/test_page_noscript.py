"""The Discord page without script (#1353): its changes go only through discord.js, so a browser
without script reads, once, that changes need script, and finds every control of a change inert
(a disabled fieldset discord.js opens), the Channels picker's old no-script Save gone."""

from __future__ import annotations

from html.parser import HTMLParser

from conftest import Env
from test_purposes import server

NEEDS_SCRIPT = "This page needs JavaScript to save changes."
VIEWS = ("/", "/setup", "/channels", "/check", "/commands")


class Controls(HTMLParser):
    """Each control inside a change's form, and whether a disabled fieldset holds it."""

    def __init__(self) -> None:
        super().__init__()
        self.stack: list[tuple[str, bool]] = []
        """Open forms and fieldsets: a form's flag says it is a change, a fieldset's disabled."""
        self.forms = 0
        self.live: list[str] = []
        self.inert = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        names = dict(attrs)
        change = tag == "form" and "data-bot-api" in names
        self.forms += change
        if tag in ("form", "fieldset"):
            self.stack.append((tag, change if tag == "form" else "disabled" in names))
        in_change = any(t == "form" and flag for t, flag in self.stack)
        if tag in ("button", "input", "select", "textarea") and in_change:
            if any(t == "fieldset" and flag for t, flag in self.stack):
                self.inert += 1
            else:
                self.live.append(self.get_starttag_text() or tag)

    def handle_endtag(self, tag: str) -> None:
        if tag in ("form", "fieldset") and self.stack:
            self.stack.pop()


async def test_without_script_the_page_says_so_once_and_no_control_is_live(env: Env) -> None:
    await server(env)
    async with env.client() as c:
        for path in VIEWS:
            r = await c.get(path, headers=env.admin())
            assert r.status_code == 200, path
            found = Controls()
            found.feed(r.text)
            assert found.forms, path
            assert found.live == [], (path, found.live)
            assert found.inert, path
            assert r.text.count(NEEDS_SCRIPT) == 1, path
            line = r.text.split(NEEDS_SCRIPT, 1)[0].rsplit("<noscript>", 1)
            assert len(line) == 2 and "</noscript>" not in line[1], path
            assert "bot-save" not in r.text, path


async def test_a_page_with_no_change_on_it_says_nothing_of_script(env: Env) -> None:
    await server(env)
    async with env.client() as c:
        r = await c.get("/", headers=env.reader())
    assert "data-bot-api" not in r.text
    assert NEEDS_SCRIPT not in r.text
