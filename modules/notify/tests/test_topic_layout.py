"""Notifications and Advanced at a PC's width (#1708; the accepted sheet 01 of #782,
docs/plans/issue-782/01-notifications.svg): the cards take the page's width, a kind's switch sits
in its title's line with the example under it in one row, and on Advanced the channel switches of
a kind share a line. theming's notify-layout.browser.test.ts measures the fixtures at 390 and
1280 px; these tests keep the fixtures equal to the pages."""

from __future__ import annotations

import os
import re
from pathlib import Path

import pytest
from conftest import Env
from test_topic_plain import ADVANCED, LIST, card, get
from topics import schedule

FIXTURES = Path(__file__).resolve().parent / "fixtures"


def _stable(drawn: str) -> str:
    """The tooltips' and switches' ids count up per process: numbered from 1 in each fixture."""
    seen: dict[str, str] = {}

    def renumber(m: re.Match[str]) -> str:
        return seen.setdefault(m.group(0), f"{m.group(1)}{len(seen) + 1}")

    return re.sub(r"(lanstage-(?:tip|sw|kind)-)\d+", renumber, drawn)


@pytest.mark.parametrize("path", [LIST, ADVANCED])
async def test_both_pages_take_the_page_s_width(env: Env, path: str) -> None:
    await env.register(schedule())
    page = await get(env, path)
    assert "lanstage-main--narrow" not in page


async def test_a_kind_s_switch_is_in_its_title_s_line(env: Env) -> None:
    await env.register(schedule())
    kind = card(await get(env, LIST), "schedule")
    head = re.search(r'<div class="lanstage-notify-kind__head">.*?</form></div>', kind, re.S)
    assert head is not None
    line = head.group(0)
    assert '<h3 class="lanstage-card__title">Schedule</h3>' in line
    assert '<span class="lanstage-notify-kind__from">Run of show</span>' in line
    assert "role=switch" in line and "name=enabled" in line
    # The switch is named by its kind for a screen reader; On or Off beside it follows its state
    # without a script, and is not read twice.
    assert re.search(r'<label for="[^"]+"><span class="lanstage-sr-only">Schedule</span>', line)
    assert '<span class="lanstage-notify-state__on" aria-hidden="true">On</span>' in line
    assert '<span class="lanstage-notify-state__off" aria-hidden="true">Off</span>' in line
    # Without a script the form still saves; topics.js hides Save and saves on a switch.
    assert "lanstage-notify-save" in line
    # The switch carries the state, so no On chip repeats it.
    assert "lanstage-badge--ok" not in kind


async def test_the_example_is_one_row_with_its_caption(env: Env) -> None:
    await env.register(schedule())
    kind = card(await get(env, LIST), "schedule")
    example = re.search(r'<figure class="lanstage-notify-example">.*?</figure>', kind, re.S)
    assert example is not None
    row = example.group(0)
    assert '<div class="lanstage-notify-example__phone">' in row
    assert '<span class="lanstage-notify-example__mark">' in row
    assert "Opening ceremony at" in row and "Starts in 10 min" in row
    assert row.index("Starts in 10 min") < row.index(">now</span>")
    assert "Example of what a phone shows" in row


async def test_each_health_check_is_one_row_of_name_and_words(env: Env) -> None:
    rows = re.findall(
        r'<li class="lanstage-notify-health__row"><div class="lanstage-notify-health__head">'
        r'.*?</div><div class="lanstage-notify-health__said">.*?</div></li>',
        await get(env, LIST),
        re.S,
    )
    assert len(rows) == 4


async def test_advanced_puts_a_kind_s_channel_switches_in_one_group(env: Env) -> None:
    """Phone notification and Discord message belong together: one line on a PC (notify.css)."""
    await env.register(schedule())
    kind = card(await get(env, ADVANCED), "schedule")
    group = re.search(
        r'<fieldset class="lanstage-field lanstage-notify-pair">.*?</fieldset>', kind, re.S
    )
    assert group is not None
    assert group.group(0).count("role=switch") == 2


@pytest.mark.parametrize(
    ("name", "path", "pattern"),
    [
        (
            "topics-kinds.html",
            LIST,
            r'<section aria-labelledby="kinds-title">.*?</section></section>',
        ),
        (
            "topics-health.html",
            LIST,
            r'<section class="lanstage-card lanstage-notify-health".*?</section>',
        ),
        ("topics-advanced.html", ADVANCED, r'<section id="group-agenda".*?</section></section>'),
    ],
)
async def test_the_fixtures_are_the_pages_as_drawn(
    env: Env, name: str, path: str, pattern: str
) -> None:
    """Rewrite them with LANSTAGE_WRITE_FIXTURES=1 when the views change."""
    await env.register(schedule())
    found = re.search(pattern, await get(env, path), re.S)
    assert found is not None
    drawn = _stable(found.group(0)) + "\n"
    if os.environ.get("LANSTAGE_WRITE_FIXTURES") == "1":
        (FIXTURES / name).write_text(drawn, encoding="utf-8")
    assert (FIXTURES / name).read_text(encoding="utf-8") == drawn
