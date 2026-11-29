"""Tests that set the log up as `main` does: `create_logger` replaces the root logger's handlers,
and with them pytest's session-wide ones (`--log-file`, `log_cli`), which no later test would
reach again unless they are put back (#888)."""

from __future__ import annotations

import logging
from collections.abc import Iterator
from contextlib import contextmanager

import pytest


@contextmanager
def kept_session_handlers(caplog: pytest.LogCaptureFixture) -> Iterator[None]:
    """Puts back the root handlers that were there before, except caplog's per-phase ones:
    pytest adds and removes those itself for each phase, and one put back would stay stale."""
    root = logging.getLogger()
    phase = type(caplog.handler)
    session = [h for h in root.handlers if not isinstance(h, phase)]
    try:
        yield
    finally:
        for handler in session:
            if handler not in root.handlers:
                root.addHandler(handler)
