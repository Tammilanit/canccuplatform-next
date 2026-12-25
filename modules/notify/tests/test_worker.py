"""The hostname's one service worker (D22 A, E6 A of the App track's plan): Notify serves it for
scope `/`, it imports admin's offline part, and its push part runs under node against stand-ins
(tests/js/worker.mjs)."""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest
from conftest import Env

HERE = Path(__file__).parent
FIXTURES = HERE / "fixtures"
"""Now as the info-page mode closes it, which js/offline.mjs keeps and opens offline: rewrite it
with LANSTAGE_WRITE_FIXTURES=1 when the page changes."""
NOTIFY_SW = HERE.parent / "src/lanstage_notify/static/sw.js"
ADMIN_SW = HERE.parents[1] / "admin/src/lanstage_admin/static/sw.js"


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_a_push_shows_its_words_and_admin_s_offline_page_still_works() -> None:
    done = subprocess.run(
        ["node", HERE / "js/worker.mjs", NOTIFY_SW, ADMIN_SW],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert done.returncode == 0, done.stderr
    assert done.stdout.strip() == "ok"


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_the_three_pages_open_offline_as_last_seen() -> None:
    done = subprocess.run(
        ["node", HERE / "js/offline.mjs", NOTIFY_SW, ADMIN_SW],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
        env={**os.environ, "TZ": "UTC"},
    )
    assert done.returncode == 0, done.stderr
    assert done.stdout.strip() == "ok"


async def test_the_closed_fixture_is_now_as_drawn(env: Env) -> None:
    env.contexts["ev-a"]["info_page_mode"] = "sign_in"
    async with env.client() as c:
        r = await c.get("/")
    assert r.headers["x-lanstage-offline"] == "closed"
    assert "<main" not in r.text
    if os.environ.get("LANSTAGE_WRITE_FIXTURES") == "1":
        (FIXTURES / "now-closed.html").write_text(r.text + "\n", encoding="utf-8")
    assert (FIXTURES / "now-closed.html").read_text(encoding="utf-8") == r.text + "\n"


async def test_the_worker_is_served_for_the_whole_hostname(env: Env) -> None:
    # Also on a hostname that is no event's: admin's organiser pages there register it too.
    for host in ("a.example.test", "nobody.example.test"):
        async with env.client(host) as c:
            r = await c.get("/sw.js")
        assert r.status_code == 200, (host, r.text)
        assert r.headers["service-worker-allowed"] == "/"
        assert r.headers["content-type"].startswith("text/javascript")
        assert r.headers["cache-control"] == "no-cache"
        assert 'importScripts("/admin/static/sw.js")' in r.text


async def test_the_worker_stays_while_notifications_are_off(env: Env) -> None:
    env.contexts["ev-a"]["flags"]["notify.enabled"] = False
    async with env.client() as c:
        assert (await c.get("/sw.js")).status_code == 200
