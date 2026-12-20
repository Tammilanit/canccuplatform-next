"""The side menu opens with the open page's item in view (O8 of the step 6 book: an archived
event's banner pushed Discord under the menu's foot): shell.js under node against a stand-in page
(tests/js/menu_scroll.mjs)."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

HERE = Path(__file__).parent
SHELL = HERE.parent / "src/lanstage_admin/static/shell.js"


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
# 680: as far as the item needs, the heading goes; 570: 4 px are needed, and the room above the
# heading takes 8 more, so the heading stays (#888); 100: in view already.
@pytest.mark.parametrize(("at", "scrolled"), [("680", "114"), ("570", "12"), ("100", "0")])
def test_the_menu_scrolls_its_open_item_into_view(at: str, scrolled: str) -> None:
    run = subprocess.run(
        ["node", HERE / "js/menu_scroll.mjs", SHELL, at],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert run.returncode == 0, run.stderr
    assert run.stdout.strip() == scrolled
