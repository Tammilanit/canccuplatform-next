"""The readiness read's one shape (contracts/admin.md, Before the doors open; #1599).

Each module with checks answers `GET /internal/<module>/readiness?tenant_id=` with
`readiness_body(...)`, to admin's service identity alone; admin reads it back with
`parse_readiness`, which drops a check it cannot read rather than the module's whole answer.
packages/kit-ts/src/readiness.ts holds the same shape for the TypeScript modules.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any

from .service import ServiceForbidden

SEVERITIES = ("serious", "minor")
READER = "admin"


@dataclass(frozen=True)
class Fix:
    """The page that fixes it: its link, the button's label, and the right that may use it."""

    href: str
    label: str
    right: str


@dataclass(frozen=True)
class ReadinessCheck:
    """One thing that would be noticed at the door. `name` names it in the folded "ready" row;
    `text` says what is wrong in one sentence and `why` why it matters, both read only while it
    is not ready. `read_right` is the right that sees the part at all."""

    id: str
    name: str
    severity: str
    ready: bool
    text: str
    why: str
    read_right: str
    fix: Fix

    def __post_init__(self) -> None:
        if self.severity not in SEVERITIES:
            raise ValueError(f"severity: one of {SEVERITIES}")

    def to_json(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "severity": self.severity,
            "ready": self.ready,
            "text": self.text,
            "why": self.why,
            "read_right": self.read_right,
            "fix": {"href": self.fix.href, "label": self.fix.label, "right": self.fix.right},
        }


def readiness_body(checks: Iterable[ReadinessCheck]) -> dict[str, Any]:
    return {"checks": [c.to_json() for c in checks]}


def only_admin(service: str | None) -> None:
    """Only admin reads readiness: the sentences name the event's gaps to its organisers."""
    if service != READER:
        raise ServiceForbidden(f"module {service or 'none'} may not read readiness")


def _text(found: Any, key: str) -> str:
    value = found.get(key) if isinstance(found, dict) else None
    if not isinstance(value, str):
        raise ValueError(key)
    return value


def _check(raw: Any) -> ReadinessCheck:
    fix = raw.get("fix") if isinstance(raw, dict) else None
    ready = raw.get("ready") if isinstance(raw, dict) else None
    if not isinstance(ready, bool):
        raise ValueError("ready")
    return ReadinessCheck(
        id=_text(raw, "id"),
        name=_text(raw, "name"),
        severity=_text(raw, "severity"),
        ready=ready,
        text=_text(raw, "text"),
        why=_text(raw, "why"),
        read_right=_text(raw, "read_right"),
        fix=Fix(_text(fix, "href"), _text(fix, "label"), _text(fix, "right")),
    )


def parse_readiness(answer: Any) -> list[ReadinessCheck] | None:
    """A module's answer as checks; None for an answer that is not the shape at all."""
    checks = answer.get("checks") if isinstance(answer, dict) else None
    if not isinstance(checks, list):
        return None
    found = []
    for raw in checks:
        try:
            found.append(_check(raw))
        except ValueError:
            continue
    return found
