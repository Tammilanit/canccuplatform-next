"""The Discord page's only write path, static/discord.js, under node against a stand-in page
(tests/js/discord_page.mjs): the body its fields build, the error codes it shows, the `made`
names and the reload of a done page that differs only by its #fragment (#888)."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

HERE = Path(__file__).parent
SCRIPT = HERE.parent / "src/lanstage_bot/static/discord.js"


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_the_page_builds_bodies_maps_errors_and_reloads() -> None:
    run = subprocess.run(
        ["node", HERE / "js/discord_page.mjs", SCRIPT],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert run.returncode == 0, run.stderr
    assert run.stdout.strip() == "ok"
