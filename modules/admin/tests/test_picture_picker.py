"""The picture field's script (static/picture.js, #1707) against the field's own markup: node runs
tests/js/picture_picker.mjs on what picture_field.py draws."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

from lanstage_admin.declarations import Setting
from lanstage_admin.picture_field import picture_html
from lanstage_admin.pictures import Picture, PictureChoice

HERE = Path(__file__).parent
FALLBACK = Setting(
    key="ready_fallback_asset_id",
    type="string",
    label="Picture to show if it is still not ready",
    default="",
    format="picture",
    help="Without a picture, the screen keeps the last slide.",
)


@pytest.mark.skipif(shutil.which("node") is None, reason="node is not installed")
def test_the_script_picks_searches_removes_and_uploads(tmp_path: Path) -> None:
    pictures = (Picture("as_poster", "poster-final.png"), Picture("as_sunset", "sunset.png"))
    choice = PictureChoice(pictures, "/admin/settings/screen/pictures", upload=True)
    # Saved: a picture that is gone since; in the field: one of the event's (a refused save's).
    markup = tmp_path / "field.html"
    markup.write_text(picture_html(FALLBACK, "as_poster", "as_gone", choice))
    run = subprocess.run(
        [
            "node",
            HERE / "js/picture_picker.mjs",
            HERE.parent / "src/lanstage_admin/static/picture.js",
            markup,
        ],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    assert run.returncode == 0, run.stderr
