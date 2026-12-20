"""What the fake Discord recorded in each test, written as JSON for a screenshot book's Discord
frames (scripts/discord-frame.mjs; the step 6 book, #874): the real commands' and living messages'
payloads, drawn as a person sees them. Loaded only on purpose, never by CI:
`LANSTAGE_BOOK_DIR=<dir> PYTHONPATH=tests pytest -p book_dump <tests>` writes one
`<dir>/<test name>.json` per test."""

from __future__ import annotations

import json
import os
import re
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from lanstage_kit.testing.discord import FakeDiscord


def _record(fake: FakeDiscord) -> dict[str, Any]:
    names = {cid: c["name"] for g in fake.guilds.values() for cid, c in g.channels.items()}
    return {
        "answers": [{"token": t, "body": b} for t, b in fake.interaction_answers],
        "edits": [{"token": t, "body": b} for t, b in fake.interaction_edits],
        "channels": {
            cid: {"name": names.get(cid), "dm_to": fake.dm_channels.get(cid), "messages": msgs}
            for cid, msgs in fake.messages.items()
        },
        "pins": fake.pins,
        # Every call in order, so each version of a message edited in place can be drawn.
        "requests": [
            {"method": r.method, "path": r.path, "body": r.body, "status": r.status}
            for r in fake.requests
        ],
    }


def _fake_of(item: pytest.Item) -> FakeDiscord | None:
    # Every world of the bot's tests stands on the `env` fixture's fake (conftest.py).
    env = getattr(item, "funcargs", {}).get("env")
    return getattr(env, "discord", None)


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_teardown(item: pytest.Item) -> Iterator[None]:
    out, fake = os.environ.get("LANSTAGE_BOOK_DIR"), _fake_of(item)
    if out and fake is not None:
        # A parametrized test's first parameter names its case: `test_x-hub`.
        spec = getattr(item, "callspec", None)
        case = f"-{spec.id.split('-')[0]}" if spec is not None else ""
        name = re.sub(r"[^A-Za-z0-9_.-]+", "-", getattr(item, "originalname", item.name) + case)
        path = Path(out) / f"{name}.json"
        path.write_text(json.dumps(_record(fake), indent=1, default=str))
    yield
