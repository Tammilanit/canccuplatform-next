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


def _schemas() -> dict[str, Any]:
    spec = yaml.safe_load((CONTRACTS / "bot.openapi.yaml").read_text())
    schemas: dict[str, Any] = spec["components"]["schemas"]
    return schemas


def _answer_schema(path: str) -> str:
    """The name of the schema the path's 200 answer refers to (contracts/bot/stats.openapi.yaml)."""
    paths = yaml.safe_load((CONTRACTS / "bot" / "stats.openapi.yaml").read_text())
    ref: str = paths[path]["get"]["responses"]["200"]["content"]["application/json"]["schema"][
        "$ref"
    ]
    return ref.rsplit("/", 1)[1]


def _mismatches(schema: dict[str, Any], value: Any, schemas: dict[str, Any], at: str) -> list[str]:
    if "$ref" in schema:
        return _mismatches(schemas[schema["$ref"].rsplit("/", 1)[1]], value, schemas, at)
    if isinstance(value, list):
        items = schema.get("items", {})
        return [
            m for i, v in enumerate(value) for m in _mismatches(items, v, schemas, f"{at}[{i}]")
        ]
    if not isinstance(value, dict) or "properties" not in schema:
        return []
    props: dict[str, Any] = schema["properties"]
    required = schema.get("required", [])
    out = [f"{at}.{k} is required but not sent" for k in required if k not in value]
    if schema.get("additionalProperties") is False:
        out += [f"{at}.{k} is sent but not declared" for k in value if k not in props]
    for k, v in value.items():
        if k in props:
            out += _mismatches(props[k], v, schemas, f"{at}.{k}")
    return out


@pytest.mark.parametrize("answer", ["GET /api/bot/stats", "GET /internal/bot/stats/games"])
def test_the_schema_declares_every_field_the_stats_send(answer: str) -> None:
    schemas = _schemas()
    name = _answer_schema(answer.split(" ", 1)[1])
    _, own, defaulted = TABLE[answer]
    found = _mismatches(schemas[name], own, schemas, f"{name}(own)")
    found += _mismatches(schemas[name], defaulted, schemas, f"{name}(defaulted)")
    assert found == []
