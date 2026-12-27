"""The quiet Remove on a run-of-show item's page and sheet (#1603, step 14 plan Q1 A): for a
mistake, nobody is told. The page's undo bar keeps the request 10 s (packages/ui undo.js), so an
undo never reaches the server; what reaches it removes as `DELETE /api/agenda/items/{id}` does."""

from __future__ import annotations

from conftest import CREW, Env, at
from test_items import add


async def test_remove_removes_quietly_and_goes_to_the_day(env: Env) -> None:
    h = env.writer()
    async with env.client() as c:
        item = await add(c, h, title="Quiz night", starts_at=at(30))
        done = await c.post(f"/items/{item['id']}/remove", data={"revision": "1"}, headers=h)
        gone = await c.get(f"/api/agenda/items/{item['id']}", headers=h)
    assert done.status_code == 303 and done.headers["location"].startswith("/agenda/?day=")
    assert gone.status_code == 404
    removed = [e for e in env.events() if e["type"] == "agenda.item.removed"]
    assert [e["data"]["item_id"] for e in removed] == [item["id"]]


async def test_a_stale_remove_is_refused_and_keeps_the_item(env: Env) -> None:
    """Two people: B edited it after A's page was drawn, so A's removal is refused."""
    h = env.writer()
    async with env.client() as c:
        item = await add(c, h, title="Quiz night", starts_at=at(30))
        await c.patch(
            f"/api/agenda/items/{item['id']}", json={"title": "Quiz", "revision": 1}, headers=h
        )
        stale = await c.post(f"/items/{item['id']}/remove", data={"revision": "1"}, headers=h)
        kept = await c.get(f"/api/agenda/items/{item['id']}", headers=h)
    assert stale.status_code == 409 and kept.status_code == 200


async def test_the_page_and_the_sheet_offer_remove_with_undo(env: Env) -> None:
    h = env.writer()
    async with env.client() as c:
        item = await add(c, h, title="Quiz night", starts_at=at(30))
        page = await c.get(f"/items/{item['id']}", headers=h)
        day = await c.get(f"/?item={item['id']}", headers=h)
        reader = await c.get(f"/items/{item['id']}", headers=env.rights.sign_in("u_crew", CREW))
    for html in (page.text, day.text):
        form = html.split(f'action="/agenda/items/{item["id"]}/remove"', 1)[1].split("</form>")[0]
        assert 'data-lanstage-undo data-undo-text="&quot;Quiz night&quot; removed"' in form
        assert 'name="revision" value="1"' in form and ">Remove</button>" in form
        # Drawn as Cancel this item… is, at its left edge, with the muted line that tells them
        # apart (#1650).
        assert '<button class="lanstage-agenda-danger">Remove</button>' in form
        assert "For mistakes only. Nobody is told." in form
    assert 'data-undo-next="/agenda/?day=' in page.text
    # The sheet's scrim goes with it: left, it would dim the day with no sheet over it.
    hide = f"#r-{item['id']}, .lanstage-agenda-side, .lanstage-agenda-backdrop"
    assert f'data-undo-hide="{hide}"' in day.text
    assert "/remove" not in reader.text
