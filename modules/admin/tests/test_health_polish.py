"""Health's and Stack health's pages after the clean-up round (#1591), held to frames 02 and 03
and plan-stack-health: a stuck card that says each thing once, Unmute as a link, "Last check"
beside Check now, a mute button that names its time, the Platform alerts card on its own row and
the "Alerts on until …" day in the product's words."""

from __future__ import annotations

import re
from dataclasses import replace
from datetime import timedelta

import pytest
from conftest import START, World, owner_and_member
from test_alert_api import dark, engine, keep_roles  # noqa: F401
from test_superadmin_sign_in import on_super, superadmin_session

from lanstage_admin.alert_kinds import words
from lanstage_admin.alert_rules import Mute
from lanstage_admin.stack_views import alerts_dialog, alerts_row


def test_the_stuck_words_say_each_thing_once() -> None:
    """The card reads "Online, drawing nothing for 12 min, since 14:53." and then what still
    works: that must not say again that it is online and draws nothing."""
    still = words("screen_stuck", "Lobby screen 3").still_works.lower()
    assert "online" not in still and "draw" not in still


async def test_unmute_on_the_muted_row_is_a_link_in_the_accent(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    until = START + timedelta(hours=1)
    await engine(world).store.save("demo", [replace(dark(), muted_until=until)])
    await engine(world).store.set_mute("demo", "screen:dev1", Mute(until, "u_x", "PC moved"))
    text = (await world.browser(owner).get("/health-view")).text
    muted = text[text.index('data-lanstage-live="muted"') :]
    unmute = re.search(r'<form[^>]*action="[^"]*/inc1/unmute"[^>]*>(.*?)</form>', muted, re.S)
    assert unmute is not None
    assert 'class="lanstage-row-way"' in unmute.group(1)
    assert "lanstage-button" not in unmute.group(1)


async def test_last_check_sits_beside_check_now(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    text = (await world.browser(owner).get("/health-view")).text
    head = text[text.index('class="lanstage-pagehead"') :]
    head = head[: head.index('class="lanstage-tabs') if 'class="lanstage-tabs' in head else 4000]
    desc = re.search(r'<p class="lanstage-pagehead__desc">(.*?)</p>', head, re.S)
    assert desc is not None and "last-check" not in desc.group(1)
    actions = head[head.index('class="lanstage-cluster"') :]
    assert actions.index('data-lanstage-live="last-check"') < actions.index("Check now")


async def test_the_mute_button_names_its_time(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    await engine(world).store.save("demo", [dark()])
    sheet = (await world.browser(owner).get("/health-view/incidents/inc1/mute")).text
    assert re.search(r'<button[^>]*type="submit"[^>]*>Mute for 1 hour</button>', sheet)
    # Each choice carries its own words, which mute-for.js puts on the button.
    assert 'value="15m" data-lanstage-says="Mute for 15 min"' in sheet
    assert 'value="until_0600" data-lanstage-says="Mute until 06:00"' in sheet
    assert "/static/mute-for.js" in sheet


def test_the_platform_alerts_card_is_not_a_lone_band_child() -> None:
    """plan-stack-health A: the card takes its own row, never two thirds of it alone."""
    row = alerts_row(None, 0)
    assert "lanstage-band" not in row
    assert 'data-lanstage-live="band"' in row


def test_the_alerts_dialog_reads_its_day_in_the_product_s_words() -> None:
    today = START.date()
    dialog = alerts_dialog(today, None, [])
    shown = (today + timedelta(days=7)).strftime("%a ") + str((today + timedelta(days=7)).day)
    assert f"{shown} {(today + timedelta(days=7)):%b}, end of day" in dialog
    assert "lanstage-day-pick__shown" in dialog
    # The field still posts the day, and the hint belongs to it.
    assert 'type="date" name="alerts_until_day"' in dialog
    hint = dialog.index("At most 14 days ahead.")
    assert dialog.rindex('class="lanstage-field lanstage-day-pick"', 0, hint) > 0


async def test_the_alerts_dialog_page_loads_its_script(world: World) -> None:
    session = await superadmin_session(world)
    async with on_super(world, session) as browser:
        text = (await browser.get("/stack/alerts")).text
    assert "end of day" in text and "/static/alerts-until.js" in text
