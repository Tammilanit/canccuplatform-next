"""Structured JSON logging on stdout."""

from __future__ import annotations

import json
import logging
import re
import sys
from datetime import UTC, datetime
from typing import Any

from .context import get_correlation_id

_STANDARD = set(logging.LogRecord("", 0, "", 0, "", None, None).__dict__.keys()) | {
    "message",
    "asctime",
    "taskName",
}


def utc_now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class JsonFormatter(logging.Formatter):
    """One JSON object per line: time, level, module, message, correlation_id, extra fields."""

    def __init__(self, module: str) -> None:
        super().__init__()
        self.module = module

    def format(self, record: logging.LogRecord) -> str:
        line: dict[str, Any] = {
            "time": datetime.fromtimestamp(record.created, UTC)
            .isoformat(timespec="milliseconds")
            .replace("+00:00", "Z"),
            "level": record.levelname.lower(),
            "module": self.module,
            "message": record.getMessage(),
        }
        correlation_id = get_correlation_id()
        if correlation_id:
            line["correlation_id"] = correlation_id
        for key, value in record.__dict__.items():
            if key not in _STANDARD and key not in line:
                line[key] = value
        if record.exc_info:
            line["error"] = self.formatException(record.exc_info)
        return json.dumps(line, default=str)


class _DropQuery(logging.Filter):
    """Cuts the query string out of uvicorn's access lines.

    OAuth callbacks carry `code` and `state` in the query (admin sign-in, bot install), and a
    reader of the log could redeem them. The path stays: it is what the access log is for.
    Works on the formatted line, not on uvicorn's argument order, so a uvicorn update that
    reorders the line cannot bring the query back.
    """

    # The request line puts a space after the target, and a raw query holds no space.
    _QUERY = re.compile(r"\?\S*")

    def filter(self, record: logging.LogRecord) -> bool:
        message = record.getMessage()
        if "?" not in message:
            return True
        args = record.args
        # uvicorn's own AccessFormatter unpacks five arguments, and the filter stays on the logger
        # for the process (#1343): cut the path's query and keep them. If the line still has a
        # query (a uvicorn that reorders them), the whole line is rewritten as before.
        if isinstance(args, tuple) and len(args) == 5 and isinstance(args[2], str):
            record.args = (*args[:2], self._QUERY.sub("", args[2]), *args[3:])
            if "?" not in record.getMessage():
                return True
            record.args = args
        record.msg, record.args = self._QUERY.sub("", message), None
        return True


_DROP_QUERY = _DropQuery()  # one instance, so a second create_logger does not add it twice


def create_logger(module: str, level: int = logging.INFO) -> logging.Logger:
    """Configure the root logger to write JSON lines to stdout and return the module's logger."""
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter(module))
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(level)
    # The modules run uvicorn with log_config=None, so its access lines reach this handler.
    logging.getLogger("uvicorn.access").addFilter(_DROP_QUERY)
    # httpx logs every request's full URL at INFO, and Discord puts interaction tokens in the
    # path: one log line lets its reader post as the bot for 15 minutes. Failures still log.
    for chatty in ("httpx", "httpcore"):
        logging.getLogger(chatty).setLevel(logging.WARNING)
    return logging.getLogger(f"lanstage.{module}")
