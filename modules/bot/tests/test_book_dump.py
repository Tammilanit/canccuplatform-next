"""The book's dump plugin (book_dump.py) never stands in the way of a test's own teardown, and
says so when two tests would write the same dump."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

pytest_plugins = ["pytester"]

WORLD = """
import pytest
from lanstage_kit.testing.discord import FakeDiscord

TORN = []

class Env:
    def __init__(self):
        self.discord = FakeDiscord()

@pytest.fixture
def env():
    yield Env()
    TORN.append(True)
"""


def run(
    pytester: pytest.Pytester, monkeypatch: pytest.MonkeyPatch, out: Path, **files: str
) -> pytest.RunResult:
    pytester.makepyfile(**files)
    monkeypatch.setenv("LANSTAGE_BOOK_DIR", str(out))
    return pytester.runpytest_inprocess(
        "-p", "no:asyncio", "-p", "book_dump", "-W", "error::pytest.PytestWarning"
    )


def test_a_missing_dump_dir_is_made_and_teardown_still_runs(
    pytester: pytest.Pytester, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    out = tmp_path / "not" / "yet"
    test = WORLD + "\ndef test_a(env):\n    pass\n\ndef test_torn():\n    assert TORN == [True]\n"
    result = run(pytester, monkeypatch, out, test_world=test)
    result.assert_outcomes(passed=2)
    assert json.loads((out / "test_a.json").read_text())["answers"] == []


def test_two_tests_writing_one_dump_are_named(
    pytester: pytest.Pytester, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    test = WORLD + "\ndef test_same(env):\n    pass\n"
    result = run(pytester, monkeypatch, tmp_path, test_one=test, test_two=test)
    assert result.ret != 0
    result.stdout.fnmatch_lines(["*test_one.py::test_same*test_two.py::test_same*"])
