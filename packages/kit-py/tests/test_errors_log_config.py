from __future__ import annotations

import io
import json
import logging
from collections.abc import Iterator

import pytest

from lanstage_kit import (
    ConfigError,
    JsonFormatter,
    KitError,
    MissingRight,
    correlation,
    create_logger,
    error_body,
    load_config,
    parse_error_body,
)

ENV = {
    "LANSTAGE_MODULE": "screen",
    "LANSTAGE_VERSION": "v0.1.0",
    "LANSTAGE_VALKEY_URL": "valkey://valkey:6379/0",
    "LANSTAGE_ADMIN_URL": "http://admin:8000/",
}


def test_error_body_shape() -> None:
    assert MissingRight("needs x").to_body() == {
        "error": {"code": "missing_right", "message": "needs x"}
    }
    err = KitError("bad slide", status=400, code="slide_invalid")
    assert (err.status, err.to_body()["error"]["code"]) == (400, "slide_invalid")


def test_parse_error_body() -> None:
    assert parse_error_body(error_body("version_conflict", "stale")) == (
        "version_conflict",
        "stale",
    )
    assert parse_error_body({"error": "x"}) is None
    assert parse_error_body([]) is None


def test_load_config() -> None:
    config = load_config(ENV)
    assert config.module == "screen"
    assert config.admin_url == "http://admin:8000"


def test_load_config_names_missing_variables() -> None:
    with pytest.raises(ConfigError, match="LANSTAGE_VALKEY_URL, LANSTAGE_ADMIN_URL"):
        load_config(
            {"LANSTAGE_MODULE": "screen", "LANSTAGE_VERSION": "v0.1.0", "LANSTAGE_VALKEY_URL": ""}
        )


def test_json_log_line_fields_and_correlation_id() -> None:
    out = io.StringIO()
    handler = logging.StreamHandler(out)
    handler.setFormatter(JsonFormatter("screen"))
    logger = logging.getLogger("test.json")
    logger.handlers[:] = [handler]
    logger.propagate = False
    logger.setLevel(logging.INFO)

    logger.info("plain")
    with correlation("req-9"):
        logger.warning("slide %s missing", 3, extra={"slide": 3})

    first, second = (json.loads(line) for line in out.getvalue().splitlines())
    assert set(first) == {"time", "level", "module", "message"}
    assert first["time"].endswith("Z")
    assert (first["level"], first["module"], first["message"]) == ("info", "screen", "plain")
    assert second["correlation_id"] == "req-9"
    assert second["message"] == "slide 3 missing"
    assert (second["level"], second["slide"]) == ("warning", 3)


@pytest.fixture
def restored_logging(caplog: pytest.LogCaptureFixture) -> Iterator[None]:
    """`create_logger` sets up the process-wide root logger; give the other tests theirs back,
    pytest's session-wide handlers (`--log-file`, `log_cli`) included. Not caplog's per-phase
    ones: pytest adds and removes those itself, and one put back would stay stale."""
    root = logging.getLogger()
    held = {name: logging.getLogger(name).level for name in ("", "httpx", "httpcore")}
    session = [h for h in root.handlers if not isinstance(h, type(caplog.handler))]
    access = logging.getLogger("uvicorn.access")
    filters = list(access.filters)
    yield
    access.filters[:] = filters
    root.handlers[:] = [h for h in root.handlers if not isinstance(h.formatter, JsonFormatter)]
    root.handlers.extend(h for h in session if h not in root.handlers)
    for name, level in held.items():
        logging.getLogger(name).setLevel(level)


def test_create_logger_keeps_http_request_lines_out(
    restored_logging: None, capsys: pytest.CaptureFixture[str]
) -> None:
    create_logger("bot")
    for name in ("httpx", "httpcore"):
        assert logging.getLogger(name).getEffectiveLevel() == logging.WARNING
    logging.getLogger("httpx").info("HTTP Request: PATCH https://h/webhooks/1/secret-token")
    logging.getLogger("httpx").warning("still shown")
    logging.getLogger("lanstage.bot").info("ours")
    out = capsys.readouterr().out
    assert "secret-token" not in out
    assert [json.loads(line)["message"] for line in out.splitlines()] == ["still shown", "ours"]
