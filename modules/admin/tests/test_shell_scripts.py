"""The shell's scripts under node against stand-ins (#1410): the offline worker answers from its
own cache (tests/js/offline_cache.mjs), and a touch without its click leaves no tap behind for a
later Enter (tests/js/tip_tap.mjs); every organiser page registers Notify's worker for the
hostname (tests/js/sw_register.mjs)."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

HERE = Path(__file__).parent
STATIC = HERE.parent / "src/lanstage_admin/static"


def run(script: str, *files: str) -> None:
    done = subprocess.run(
        ["node", HERE / "js" / script, *(STATIC / f for f in files)],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert done.returncode == 0, done.stderr
    assert done.stdout.strip() == "ok"


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_offline_answers_come_from_the_worker_s_own_cache() -> None:
    run("offline_cache.mjs", "sw.js")


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_a_touch_without_its_click_leaves_no_tap_behind() -> None:
    run("tip_tap.mjs", "shell.js")


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_organiser_pages_register_notify_s_worker_for_the_hostname() -> None:
    run("sw_register.mjs", "shell.js")
