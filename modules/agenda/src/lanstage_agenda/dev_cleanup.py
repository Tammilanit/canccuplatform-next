"""The dev-only test-run cleanup (#1034; contracts/agenda.md, Dev only: the test-run cleanup).

The tournament asks agenda to drop a Test Cup's items. Each session is removed as the mirror
removes it on `tournament.session.removed` (tombstone, item gone, `agenda.item.removed` sent), so
Screen and the bot, which keep copies and replay agenda's stream, drop theirs too; then the
items' log, fired reminders, undo steps and the last post go. The tombstones stay (kept by
design): agenda replays the tournament's stream from the start, and without them its
`tournament.session.added` would make the items again. Only on a dev server and only for the
tournament."""

from __future__ import annotations

from typing import Any

from lanstage_kit import Event, ServiceForbidden, tenant_scope
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import mirror
from .deps import deps
from .internal import _known_event
from .model import invalid

# Each kind of row of the run's items, by the item ids ($1) and the session ids ($2).
ROWS = [
    ("agenda_items", "id = ANY($1::text[]) OR tournament_session_id = ANY($2::text[])"),
    ("agenda_changes", "item_id = ANY($1::text[])"),
    ("agenda_reminders_fired", "item_id = ANY($1::text[])"),
    ("agenda_undo", "steps::text LIKE ANY(SELECT '%' || i || '%' FROM unnest($1::text[]) i)"),
    (
        "agenda_last_post",
        "data::text LIKE ANY(SELECT '%' || i || '%' FROM unnest($1::text[] || $2::text[]) i)",
    ),
]


def _scope(request: Request, body: Any) -> tuple[str, list[str], list[str]]:
    if request.state.service != "tournament":
        raise ServiceForbidden(f"module {request.state.service} may not call this")

    def ids(name: str) -> list[str]:
        value = body.get(name) if isinstance(body, dict) else None
        if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
            raise invalid(f"`{name}` is a list of ids")
        return value

    tournament = body.get("tournament_id") if isinstance(body, dict) else None
    if not isinstance(tournament, str) or tournament == "":
        raise invalid("`tournament_id` names the Test Cup")
    return tournament, ids("session_ids"), ids("agenda_item_ids")


async def _item_ids(conn: Any, tournament: str, sessions: list[str], known: list[str]) -> list[str]:
    rows = await conn.fetch(
        "SELECT id FROM agenda_items WHERE tournament_id = $1 OR tournament_session_id = ANY($2)",
        tournament,
        sessions,
    )
    return sorted({*known, *(r["id"] for r in rows)})


async def _rows(conn: Any, items: list[str], sessions: list[str], drop: bool) -> dict[str, int]:
    out: dict[str, int] = {}
    for table, cond in ROWS:
        # Each statement names both lists, so Postgres types each one it is sent.
        where = f"({cond}) AND $1::text[] IS NOT NULL AND $2::text[] IS NOT NULL"
        sql = (
            f"DELETE FROM {table} WHERE {where} RETURNING 1"
            if drop
            else f"SELECT 1 FROM {table} WHERE {where}"
        )
        n = len(await conn.fetch(sql, items, sessions))
        if n > 0:
            out[table] = n
    return out


async def cleanup(request: Request) -> Response:
    tournament, sessions, known = _scope(request, await request.json())
    tenant_id = await _known_event(request)
    d = deps(request)
    with tenant_scope(tenant_id):
        async with d.db.tenant() as conn:
            items = await _item_ids(conn, tournament, sessions, known)
            removed = len(await conn.fetch("SELECT 1 FROM agenda_items WHERE id = ANY($1)", items))
        for session_id in sessions:
            # The mirror's own remove; a session already tombstoned is skipped there.
            event = Event(
                f"test-cleanup-{session_id}",
                "tournament.session.removed",
                1,
                d.now().isoformat(),
                "tournament",
                {"session_id": session_id, "actor_user_id": None},
                tenant=tenant_id,
            )
            await mirror.handle(d, event)
        async with d.db.tenant() as conn:
            out = await _rows(conn, items, sessions, drop=True)
    # Every item the rows' delete took was among `items`, already counted before the mirror pass.
    out.pop("agenda_items", None)
    if removed > 0:
        out["agenda_items"] = removed
    return JSONResponse({"removed": out})


async def residue(request: Request) -> Response:
    tournament, sessions, known = _scope(request, await request.json())
    tenant_id = await _known_event(request)
    d = deps(request)
    with tenant_scope(tenant_id):
        async with d.db.tenant() as conn:
            items = await _item_ids(conn, tournament, sessions, known)
            left = await _rows(conn, items, sessions, drop=False)
    return JSONResponse({"left": left})


ROUTES = [
    Route("/internal/agenda/dev/cleanup", cleanup, methods=["POST"]),
    Route("/internal/agenda/dev/residue", residue, methods=["POST"]),
]
