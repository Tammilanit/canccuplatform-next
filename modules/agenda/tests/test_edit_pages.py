"""Delay, cancel and "show on screens now" from the pages: the preview first, then the change."""

from __future__ import annotations

from datetime import timedelta

import pytest
from conftest import CREW, NOW, Env, at
from lanstage_kit import KitError, tenant_scope
from test_items import add

from lanstage_agenda import edits


def variant(html: str, following: int, announce: int) -> str:
    """The rows and buttons confirm.css shows when these boxes are ticked (delay_pages.py)."""
    start = html.index(f'data-following="{following}" data-announce="{announce}"')
    end = html.find('class="lanstage-agenda-variant"', start)
    return html[start : end if end != -1 else len(html)]


async def test_delay_confirms_what_moves_what_stays_and_who_hears(env: Env) -> None:
    h = env.writer()
    async with env.client() as c:
        dinner = await add(c, h, starts_at=at(-30), ends_at=at(60))
        semis = await add(c, h, title="Semis", kind="tournament", starts_at=at(90))
        quiet = await add(
            c, h, title="Quiet", kind="quiet_hours", starts_at=at(480), ends_at=at(900)
        )
        far = await add(c, h, title="Breakfast", starts_at=at(960))
        env.store.calls.clear()
        choose = await c.get(f"/items/{dinner['id']}/delay", headers=h)
        confirm = await c.get(f"/items/{dinner['id']}/delay?minutes=15", headers=h)
    # Only this item by default (#388): the items after it are an option, counted; telling
    # people is the default.
    assert "Also move the 2 items after it" in choose.text
    assert 'name="following" value=1>' in choose.text
    assert 'name="announce" value=1 checked>' in choose.text
    assert "Pick how long" in choose.text and "lanstage-agenda-variant" not in choose.text
    # The confirm shows at once, with the defaults ticked: no separate preview step.
    text = confirm.text
    assert 'name="following" value=1>' in text and 'name="announce" value=1 checked>' in text
    assert '<h2 class="lanstage-card__title">Delay it by 15 min?</h2>' in text
    both = variant(text, 1, 1)
    assert "Running, so its start stays; it ends <b>18:15</b> <s>18:00</s>" in both
    assert "Semis <b>18:45</b> <s>18:30</s> · Breakfast <b>09:15</b> <s>09:00</s>" in both
    assert "Quiet stays at 01:00: quiet hours never move with a delay." in both
    assert "<dt>Phones</dt><dd>One notice to everyone who follows the schedule, by push" in both
    assert "Quiet for 1 item starting more than 2 h from now." in both
    assert "<dt>Discord</dt><dd>A post in the event&#x27;s channel.</dd>" in both
    assert ">Delay 3 items and tell everyone</button>" in both
    assert ">Don't delay</a>" in both
    alone = variant(text, 0, 1)
    assert "<dt>The day</dt><dd>The 2 items after it keep their times.</dd>" in alone
    assert "Semis" not in alone
    assert ">Delay and tell everyone</button>" in alone
    quietly = variant(text, 0, 0)
    assert "<dt>Phones</dt><dd>No push, and a reminder" in quietly
    assert ">Delay quietly</button>" in quietly
    assert ">Delay 3 items quietly</button>" in variant(text, 1, 0)
    assert env.store.calls == []  # a confirm changes nothing
    del quiet, far, semis


async def test_a_delay_chip_opens_the_confirm_over_the_day(env: Env) -> None:
    """Sheet 5: the confirm as a dialog over the run of show (a bottom sheet on a phone), with the
    delay page's rows and buttons; Close and Don't delay lead back to the same day view."""
    h = env.writer()
    async with env.client() as c:
        await add(c, h, title="Dinner", starts_at=at(-30), ends_at=at(60))
        semis = await add(c, h, title="Semis", kind="tournament", starts_at=at(90))
        await add(c, h, title="Final", kind="tournament", starts_at=at(150))
        day = await c.get(f"/?item={semis['id']}", headers=h)
        query = {"item": semis["id"], "delay": semis["id"], "minutes": "10"}
        opened = await c.get("/", params=query, headers=h)
        crew = await c.get("/", params=query, headers=env.rights.sign_in("u_crew", CREW))
        gone = await c.get("/", params={**query, "delay": "nope"}, headers=h)
    back = f"/agenda/?item={semis['id']}"
    assert "<dialog" not in day.text
    assert f'href="{back}&amp;delay={semis["id"]}&amp;minutes=10">+10</a>' in day.text
    text = opened.text
    sheet = text.split('<dialog open class="lanstage-agenda-sheet"')[1].split("</dialog>")[0]
    assert ">Delay Semis by 10 min?</h2>" in sheet
    assert f'action="/agenda/items/{semis["id"]}/delay"' in sheet
    assert 'name="revision" value="1"' in sheet and 'name="minutes" value="10"' in sheet
    assert "Also move the 1 item after it" in sheet
    assert 'name="announce" value=1 checked>' in sheet
    assert "<dt>Starts</dt><dd><b>18:40</b> <s>18:30</s>" in variant(sheet, 0, 1)
    assert "<dt>The day</dt><dd>The item after it keeps its time.</dd>" in variant(sheet, 0, 1)
    assert ">Delay and tell everyone</button>" in variant(sheet, 0, 1)
    assert "Final <b>19:40</b> <s>19:30</s>" in variant(sheet, 1, 1)
    assert ">Delay 2 items quietly</button>" in variant(sheet, 1, 0)
    assert f'class="lanstage-button lanstage-button--secondary" href="{back}">Don' in sheet
    assert f'lanstage-agenda-sheet__close" href="{back}">' in sheet
    assert f'<a class="lanstage-agenda-scrim" href="{back}"' in text
    # The day stays under it, its picked item included.
    assert "lanstage-agenda-list" in text and ">Semis</a></h2>" in text
    # Only for those who may delay, and only for an item there is.
    assert "<dialog" not in crew.text and "<dialog" not in gone.text


async def test_confirming_a_delay_applies_it_unless_the_agenda_changed(env: Env) -> None:
    h = env.writer()
    async with env.client() as c:
        dinner = await add(c, h, ends_at=at(120))
        show = await add(c, h, title="Show", starts_at=at(180))
        form = {"revision": "1", "minutes": "15", "following": "1", "agenda_version": "2"}
        await add(c, h, title="Late addition", starts_at=at(240))
        stale = await c.post(f"/items/{dinner['id']}/delay", data=form, headers=h)
        done = await c.post(
            f"/items/{dinner['id']}/delay", data={**form, "agenda_version": "3"}, headers=h
        )
        items = (await c.get("/api/agenda/items", headers=h)).json()["items"]
        again = await c.get(stale.headers["location"].removeprefix("/agenda"), headers=h)
    assert stale.status_code == 303 and "changed=1" in stale.headers["location"]
    assert "The run of show changed meanwhile" in again.text
    assert done.status_code == 303
    assert done.headers["location"].startswith("/agenda/?day=2026-11-20&done=delayed&undo=un_")
    assert [i["delay_minutes"] for i in items] == [15, 15, 15]
    delayed = [e for e in env.events() if e["type"] == "agenda.item.delayed"]
    assert len(delayed) == 3 and {e["data"]["item"]["id"] for e in delayed} >= {show["id"]}


async def test_a_refused_delay_says_why_on_the_page(env: Env) -> None:
    h = env.writer()
    async with env.client() as c:
        item = await add(c, h, starts_at=at(-30), ends_at=at(60))
        response = await c.get(f"/items/{item['id']}/delay?other=-90", headers=h)
    assert "the shift would end" in response.text and "<dt>Starts</dt>" not in response.text
    assert "Delay quietly" not in response.text


async def test_cancel_previews_then_cancels(env: Env) -> None:
    h = env.writer()
    async with env.client() as c:
        item = await add(c, h, title="Crew lunch", visibility="crew", starts_at=at(30))
        preview = await c.get(f"/items/{item['id']}/cancel", headers=h)
        done = await c.post(f"/items/{item['id']}/cancel", data={"revision": "1"}, headers=h)
        again = await c.get(f"/items/{item['id']}/cancel", headers=h)
        cancelled = (await c.get(f"/api/agenda/items/{item['id']}", headers=h)).json()
    assert "Crew lunch at 17:30 is cancelled" in preview.text
    assert "<dt>Screens</dt><dd>Nothing; crew items never show on a screen.</dd>" in preview.text
    assert "<dt>Phones</dt><dd>A notice to the crew who follow the schedule" in preview.text
    assert done.status_code == 303 and cancelled["status"] == "cancelled"
    assert again.status_code == 409 and "already cancelled" in again.text


async def test_show_now_brings_an_item_forward_so_screens_show_it(env: Env) -> None:
    h = env.writer()
    env.clock[0] = NOW + timedelta(seconds=30)
    async with env.client() as c:
        quiz = await add(c, h, title="Quiz", starts_at=at(45), ends_at=at(105))
        doors = await add(c, h, title="Doors", kind="doors", starts_at=at(45))
        preview = await c.get(f"/items/{quiz['id']}/show-now", headers=h)
        await c.post(f"/items/{quiz['id']}/show-now", data={"revision": "1"}, headers=h)
        await c.post(f"/items/{doors['id']}/show-now", data={"revision": "1"}, headers=h)
        now = (await c.get("/api/agenda/now", headers=h)).json()
    assert "<dt>Starts</dt><dd><b>17:00</b> <s>17:45</s>, ends 18:00</dd>" in preview.text
    # With an end it runs now; a moment becomes the next thing, within the minute.
    assert [i["id"] for i in now["current"]] == [quiz["id"]]
    assert now["current"][0]["delay_minutes"] == -45
    assert [i["id"] for i in now["next"]] == [doors["id"]]
    assert now["next"][0]["starts_at"] == at(1)


async def test_show_now_refuses_what_it_cannot_bring_forward(env: Env) -> None:
    h = env.writer()
    async with env.client() as c:
        running = await add(c, h, starts_at=at(-5), ends_at=at(60))
        far = await add(c, h, title="Tomorrow", starts_at=at(60 * 13))
        shown = await c.get(f"/items/{running['id']}/show-now", headers=h)
        refused = await c.get(f"/items/{far['id']}/show-now", headers=h)
    assert "Screens already show it" in shown.text
    assert refused.status_code == 400 and "more than 12 hours" in refused.text


async def test_enter_in_other_previews_the_typed_minutes_not_a_chip(env: Env) -> None:
    h = env.writer()
    async with env.client() as c:
        item = await add(c, h, ends_at=at(120))
        form = (await c.get(f"/items/{item['id']}/delay", headers=h)).text
        typed = await c.get(f"/items/{item['id']}/delay?other=-20&following=1", headers=h)
        chip = await c.get(f"/items/{item['id']}/delay?minutes=15&other=-20", headers=h)
    # The form's first button, the one Enter uses, sends no chip.
    first = form.split('lanstage-agenda-choice">')[1].split("<button ")[1].split("</button>")[0]
    assert "name=" not in first and "formmethod=get" in first
    assert "Bring it forward 20 min?" in typed.text and ">Bring forward quietly<" in typed.text
    assert "Delay it by 15 min?" in chip.text  # a tapped chip wins


async def test_minutes_typed_after_the_confirm_get_their_own_confirm(env: Env) -> None:
    h = env.writer()
    async with env.client() as c:
        item = await add(c, h, ends_at=at(120))
        chip = await c.get(f"/items/{item['id']}/delay?minutes=5&other=20", headers=h)
        form = {"revision": "1", "minutes": "5", "other": "20", "chosen": "1"}
        form["agenda_version"] = "1"
        retyped = await c.post(f"/items/{item['id']}/delay", data=form, headers=h)
        again = await c.get(retyped.headers["location"].removeprefix("/agenda"), headers=h)
        unchanged = (await c.get(f"/api/agenda/items/{item['id']}", headers=h)).json()
        delayed = [e for e in env.events() if e["type"] == "agenda.item.delayed"]
        same = await c.post(f"/items/{item['id']}/delay", data={**form, "other": "5"}, headers=h)
        moved = (await c.get(f"/api/agenda/items/{item['id']}", headers=h)).json()
    assert 'name=other min=-720 max=720 value="">' in chip.text  # a tapped chip empties it
    assert retyped.status_code == 303 and "other=20" in retyped.headers["location"]
    assert "minutes=" not in retyped.headers["location"]
    assert "Delay it by 20 min?" in again.text and ">Delay quietly<" in again.text
    assert unchanged["revision"] == 1 and unchanged["delay_minutes"] == 0
    assert delayed == []
    assert same.status_code == 303 and moved["delay_minutes"] == 5


async def test_the_delay_refuses_a_change_of_the_agenda_under_its_lock(env: Env) -> None:
    h = env.writer()
    async with env.client() as c:
        item = await add(c, h, ends_at=at(120))
    session = env.rights.sessions["u_org"]
    d = env.deps
    with tenant_scope("ev-a"):
        with pytest.raises(KitError) as refused:
            await edits.delay(d, session, item["id"], 1, 15, True, expected_version=0)
        _, moved = await edits.delay(d, session, item["id"], 1, 15, True, expected_version=1)
    assert refused.value.code == "agenda_changed"
    assert moved[0]["delay_minutes"] == 15


async def test_show_now_keeps_the_delay_limit_at_the_confirm(env: Env) -> None:
    h = env.writer()
    async with env.client() as c:
        far = await add(c, h, title="Tomorrow", starts_at=at(60 * 13))
        response = await c.post(f"/items/{far['id']}/show-now", data={"revision": "1"}, headers=h)
        unchanged = (await c.get(f"/api/agenda/items/{far['id']}", headers=h)).json()
    assert response.status_code == 400 and "more than 12 hours" in response.text
    assert unchanged["revision"] == 1
