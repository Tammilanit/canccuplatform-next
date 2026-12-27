"""The undo and question markup (#1603) equals packages/ui's, case by case."""

import json
from pathlib import Path
from typing import Any

import pytest

from lanstage_kit.ui_undo import ask_attrs, undo_attrs, undo_bar


def _cases() -> Path:
    # mutmut runs the tests from a copy (mutants/), one level deeper, so walk up, not a fixed depth.
    for parent in Path(__file__).resolve().parents:
        found = parent / "ui" / "test" / "undo-cases.json"
        if found.exists():
            return found
    raise FileNotFoundError("ui/test/undo-cases.json not found above the test")


CASES = json.loads(_cases().read_text(encoding="utf-8"))


def same(markup: str) -> str:
    # Python writes an apostrophe as &#x27;, TypeScript as &#39;: the same character.
    return markup.replace("&#x27;", "&#39;")


@pytest.mark.parametrize("case", CASES["ask"])
def test_ask_attrs(case: dict[str, Any]) -> None:
    assert same(ask_attrs(**case["in"])) == case["out"]


@pytest.mark.parametrize("case", CASES["undo"])
def test_undo_attrs(case: dict[str, Any]) -> None:
    assert same(undo_attrs(**case["in"])) == case["out"]


@pytest.mark.parametrize("case", CASES["bar"])
def test_undo_bar(case: dict[str, Any]) -> None:
    args = dict(case["in"])
    assert same(undo_bar(args.pop("text"), args.pop("url"), **args)) == case["out"]
