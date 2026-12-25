"""`GET /internal/agenda/readiness` (contracts/agenda.md, For admin; #1599): what admin's "Before
the doors open" asks of the run of show. It has items, and every item that needs an end has one:
the screens' progress bars, "until" lines and the day's phase all read an item's end."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from lanstage_kit import tenant_scope
from lanstage_kit.readiness import Fix, ReadinessCheck, only_admin, readiness_body
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import model, store
from .deps import deps
from .internal import known_event

# Moments in time: the doors opening and a ceremony's call (a raffle, an award) need no end
# (contracts/agenda.md, Items: `ends_at` is null for a moment in time).
NO_END_KINDS = frozenset({"doors", "ceremony"})
NAMED = 3
WORDS = ("No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten")
WRITE = "agenda.items.write"


def _count(n: int, noun: str) -> str:
    word = WORDS[n] if n < len(WORDS) else str(n)
    return f"{word} {noun}{'' if n == 1 else 's'}"


def _names(titles: Sequence[str]) -> str:
    shown = list(titles[:NAMED])
    rest = len(titles) - len(shown)
    if rest:
        return f"{', '.join(shown)} and {rest} more."
    if len(shown) == 1:
        return f"{shown[0]}."
    return f"{', '.join(shown[:-1])} and {shown[-1]}."


def checks(rows: Sequence[Any]) -> list[ReadinessCheck]:
    live = [r for r in rows if r["status"] != "cancelled"]
    open_ended = [
        str(r["title"]) for r in live if r["ends_at"] is None and r["kind"] not in NO_END_KINDS
    ]
    return [
        ReadinessCheck(
            id="agenda.items",
            name="run of show",
            severity="serious",
            ready=bool(live),
            text="The run of show is empty",
            why="The screens, the hub and the reminders all read it.",
            read_right=WRITE,
            fix=Fix("/agenda/add", "Add items", WRITE),
        ),
        ReadinessCheck(
            id="agenda.ends",
            name="end times",
            severity="minor",
            ready=not open_ended,
            text=f"{_count(len(open_ended), 'item')} {'has' if len(open_ended) == 1 else 'have'}"
            " no end time",
            why=_names(open_ended) if open_ended else "",
            # The titles may be crew items': only those who see crew items see the row.
            read_right="agenda.crew.read",
            fix=Fix("/agenda/", "Fix the times", WRITE),
        ),
    ]


async def readiness(request: Request) -> Response:
    only_admin(request.state.service)
    tenant_id = await known_event(request)
    with tenant_scope(tenant_id):
        async with deps(request).db.tenant() as conn:
            rows = await store.items(conn, frozenset(model.VISIBILITIES))
    return JSONResponse(readiness_body(checks(rows)))


ROUTES = [Route("/internal/agenda/readiness", readiness, methods=["GET"])]
