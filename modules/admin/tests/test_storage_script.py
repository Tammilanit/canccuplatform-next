"""The Storage section's script (#949): storage.js runs under node against a stand-in for the
section (tests/js/storage_form.mjs)."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

HERE = Path(__file__).parent
STATIC = HERE.parent / "src/lanstage_admin/static"


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_save_waits_for_a_passed_test_of_the_values_in_the_form() -> None:
    run = subprocess.run(
        ["node", HERE / "js/storage_form.mjs", STATIC / "storage.js"],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert run.returncode == 0, run.stderr
    assert run.stdout.strip() == "ok"
