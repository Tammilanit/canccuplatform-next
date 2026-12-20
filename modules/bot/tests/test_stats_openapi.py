"""The stats answers' OpenAPI schemas say what the bot sends (contracts/bot.openapi.yaml): every
field of every answer in test_stats_defaulted's table, the event's own window and the defaulted
one, is declared where the schema allows no other, and every required field is there. A field the
code adds without the schema, or a field the schema requires that an answer leaves out (`since`
while `window_defaulted`, #990), fails here."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
import yaml
from test_stats_defaulted import TABLE

CONTRACTS = Path(__file__).resolve().parents[3] / "contracts"


def _load(path: Path) -> Any:
    return yaml.safe_load(path.read_text())


def _resolve(ref: str, base: Path) -> tuple[Any, Path]:
    """The node a `$ref` points to, and the file it is in (refs are relative to their file)."""
    file, _, pointer = ref.partition("#")
    path = (base.parent / file).resolve() if file else base
    node = _load(path)
    for part in pointer.strip("/").split("/"):
        if part:
            node = node[part.replace("~1", "/").replace("~0", "~")]
    return node, path


def _mismatches(schema: dict[str, Any], value: Any, base: Path, at: str) -> list[str]:
    if "$ref" in schema:
        target, path = _resolve(schema["$ref"], base)
        return _mismatches(target, value, path, at)
    if isinstance(value, list):
        items = schema.get("items", {})
        return [m for i, v in enumerate(value) for m in _mismatches(items, v, base, f"{at}[{i}]")]
    if not isinstance(value, dict) or "properties" not in schema:
        return []
    props: dict[str, Any] = schema["properties"]
    required = schema.get("required", [])
    out = [f"{at}.{k} is required but not sent" for k in required if k not in value]
    if schema.get("additionalProperties") is False:
        out += [f"{at}.{k} is sent but not declared" for k in value if k not in props]
    for k, v in value.items():
        if k in props:
            out += _mismatches(props[k], v, base, f"{at}.{k}")
    return out


@pytest.mark.parametrize("answer", ["GET /api/bot/stats", "GET /internal/bot/stats/games"])
def test_the_schema_declares_every_field_the_stats_send(answer: str) -> None:
    """The 200 answer of the path as bot.openapi.yaml routes it, through every `$ref`."""
    bot = CONTRACTS / "bot.openapi.yaml"
    path_item, base = _resolve(f"#/paths/{answer.split(' ', 1)[1].replace('/', '~1')}", bot)
    if "$ref" in path_item:
        path_item, base = _resolve(path_item["$ref"], base)
    schema = path_item["get"]["responses"]["200"]["content"]["application/json"]["schema"]
    _, own, defaulted = TABLE[answer]
    found = _mismatches(schema, own, base, "own")
    found += _mismatches(schema, defaulted, base, "defaulted")
    assert found == []
