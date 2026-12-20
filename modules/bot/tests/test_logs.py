"""The test helper that keeps pytest's session-wide log handlers (#888)."""

from __future__ import annotations

import logging

import pytest
from lanstage_kit import create_logger
from logs import kept_session_handlers


def test_the_session_handlers_come_back_after_create_logger(
    caplog: pytest.LogCaptureFixture,
) -> None:
    root = logging.getLogger()
    session = logging.NullHandler()  # stands for pytest's --log-file handler
    root.addHandler(session)
    held = root.level
    try:
        with kept_session_handlers(caplog):
            create_logger("bot")
            assert session not in root.handlers
            for handler in list(root.handlers):
                if not isinstance(handler, type(caplog.handler)):
                    root.removeHandler(handler)  # the JSON one, as the fixtures do
        assert session in root.handlers
        assert sum(isinstance(h, type(caplog.handler)) for h in root.handlers) <= 2
    finally:
        root.removeHandler(session)
        root.setLevel(held)
