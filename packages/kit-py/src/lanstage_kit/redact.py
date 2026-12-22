"""Log redaction (D13): canccumanager's four patterns, ported as is. Applied to every log line and
action output a person reads (the ops sidecar's logs, admin's Fixes), so a token a part logged by
mistake never reaches a page. kit-ts's redact.ts holds the same patterns; their tests match."""

from __future__ import annotations

import re
from collections.abc import Iterable

REDACTED = "[redacted]"
PATTERNS = tuple(
    re.compile(p, re.IGNORECASE)
    for p in (
        r"bearer\s+[a-z0-9._~+/=-]{8,}",
        r"(token|secret|password|passwd|api[_-]?key|authorization)([\"']?\s*[:=]\s*)[\"']?[^\s\"',;]+",
        r"https://discord(app)?\.com/api/webhooks/\S+",
        r"[a-z0-9_-]{24,}\.[a-z0-9_-]{6,}\.[a-z0-9_-]{27,}",
    )
)


def redact_line(line: str) -> str:
    for pattern in PATTERNS:
        line = pattern.sub(REDACTED, line)
    return line


def redact_lines(lines: Iterable[str]) -> list[str]:
    return [redact_line(line) for line in lines]
