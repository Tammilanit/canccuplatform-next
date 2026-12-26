"""The undo and question markup (#1603) equals packages/ui's, case by case."""

import json
from pathlib import Path
from typing import Any

import pytest

from lanstage_kit.ui_undo import ask_attrs, undo_attrs, undo_bar

CASES = json.loads(
    (Path(__file__).resolve().parents[2] / "ui/test/undo-cases.json").read_text(encoding="utf-8")
)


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
