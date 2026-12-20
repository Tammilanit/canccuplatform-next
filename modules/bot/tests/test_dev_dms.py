"""The dev DM allowlist on the Discord page (#1038; contracts/bot.md, Direct messages): on a dev
host the crew lead lists who may get DMs while the platform is tried on the real server; the list
is the bot's setting `dev_dm_allowlist`, written through admin like the statistics' reset."""

from __future__ import annotations

import re
from typing import Any

import pytest
from conftest import Env
from fakes import FakeSettings
from lanstage_kit.page_check import page_problems
from test_guild import bound
from test_pages import page, ready, words

PO, TESTER = "100000000000009001", "100000000000009002"
API = "/api/bot/dms/dev-allowlist"


async def put(env: Env, body: Any, headers: dict[str, str] | None = None) -> Any:
    async with env.client() as c:
        return await c.put(API, json=body, headers=headers or env.admin())


async def test_the_event_admin_sets_the_allowlist(env: Env) -> None:
    kept = env.deps.settings = FakeSettings()
    r = await put(env, {"discord_user_ids": [PO, "", f" {TESTER} ", PO]})
    assert r.status_code == 200 and r.json() == {"discord_user_ids": [PO, TESTER]}
    assert kept.writes == [({"dev_dm_allowlist": [PO, TESTER]}, "u_org")]
    r = await put(env, {"discord_user_ids": [""]})
    assert r.json() == {"discord_user_ids": []} and kept.values["dev_dm_allowlist"] == []


async def test_a_change_made_meanwhile_is_read_again_and_the_list_written(env: Env) -> None:
    kept = env.deps.settings = FakeSettings(conflicts=1)
    r = await put(env, {"discord_user_ids": [PO]})
    assert r.status_code == 200 and kept.loads == 1 and len(kept.writes) == 1


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"discord_user_ids": PO},
        {"discord_user_ids": ["@everyone"]},
        {"discord_user_ids": [PO], "more": 1},
        {"discord_user_ids": [str(100000000000009000 + n) for n in range(51)]},
    ],
)
async def test_anything_but_a_list_of_discord_ids_is_refused(env: Env, body: Any) -> None:
    kept = env.deps.settings = FakeSettings()
    r = await put(env, body)
    assert r.status_code == 400 and r.json()["error"]["code"] == "invalid_request"
    assert kept.writes == []


async def test_only_the_event_admin_sets_it_and_never_on_an_archived_event(env: Env) -> None:
    kept = env.deps.settings = FakeSettings()
    r = await put(env, {"discord_user_ids": [PO]}, env.reader())
    assert r.status_code == 403 and r.json()["error"]["code"] == "missing_right"
    env.contexts["ev-a"]["status"] = "archived"
    r = await put(env, {"discord_user_ids": [PO]})
    assert r.status_code == 409 and r.json()["error"]["code"] == "event_archived"
    assert kept.writes == []


async def test_the_overview_on_a_dev_host_lists_who_gets_dms(env: Env) -> None:
    await bound(env)
    await ready(env)
    env.deps.dev, env.deps.settings = True, FakeSettings({"dev_dm_allowlist": [PO, TESTER]})
    r = await page(env, "/")
    assert page_problems(r.text) == []
    section = r.text.split("Direct messages on this dev host", 1)[1].split("</section>", 1)[0]
    assert "only to the Discord accounts listed here" in words(r)
    assert f"<code>{PO}</code>" in section and f"<code>{TESTER}</code>" in section
    forms = section.split(f'data-bot-api="{API}"')[1:]
    assert len(forms) == 3  # a Remove for each, then Add
    remove_po, _, add = forms
    assert f'value="{TESTER}"' in remove_po and f'value="{PO}"' not in remove_po
    assert f'value="{PO}"' in add and f'value="{TESTER}"' in add and "Add" in add


async def test_an_empty_allowlist_says_nobody_gets_a_dm(env: Env) -> None:
    await bound(env)
    await ready(env)
    env.deps.dev, env.deps.settings = True, FakeSettings()
    section = words(await page(env, "/")).split("Direct messages on this dev host", 1)[1]
    assert "Nobody is listed, so nobody gets a DM." in section


async def test_a_reader_sees_the_list_but_no_change(env: Env) -> None:
    await bound(env)
    await ready(env)
    env.deps.dev, env.deps.settings = True, FakeSettings({"dev_dm_allowlist": [PO]})
    r = await page(env, "/", env.reader())
    assert f"<code>{PO}</code>" in r.text and API not in r.text


async def test_a_release_host_shows_no_allowlist(env: Env) -> None:
    await bound(env)
    await ready(env)
    env.deps.settings = FakeSettings({"dev_dm_allowlist": [PO]})
    assert "Direct messages on this dev host" not in (await page(env, "/")).text


async def test_an_unread_allowlist_says_nobody_gets_a_dm_until_admin_answers(env: Env) -> None:
    await bound(env)
    await ready(env)
    env.deps.dev, env.deps.settings = True, FakeSettings(down=True)
    r = await page(env, "/")
    assert r.status_code == 200 and page_problems(r.text) == []
    section = words(r).split("Direct messages on this dev host", 1)[1]
    assert "Until it does, nobody gets a DM." in section and API not in r.text


async def test_the_add_field_takes_a_pasted_id_with_stray_spaces(env: Env) -> None:
    """#1258: the browser's own check matches what the API keeps (it strips each id), so a
    pasted id with a space around it is not refused before it is sent."""
    await bound(env)
    await ready(env)
    env.deps.dev, env.deps.settings = True, FakeSettings({"dev_dm_allowlist": [PO]})
    section = (await page(env, "/")).text.split("Direct messages on this dev host", 1)[1]
    [pattern] = re.findall(r'pattern="([^"]+)"', section)
    for typed in (TESTER, f" {TESTER}", f"{TESTER}  "):
        assert re.fullmatch(pattern, typed), typed
    for typed in ("<@100000000000000701>", "1234", "Alice"):
        assert not re.fullmatch(pattern, typed), typed
