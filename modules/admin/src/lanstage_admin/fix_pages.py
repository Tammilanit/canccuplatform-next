"""The Fixes pages on the superadmin hostname (#1304, sheet 07): the rules and the log, a rule's
switch, and a part's last 200 lines. The restart dialog sits over Stack health
(stack_pages.py); an incident's typed actions are alert_pages.py's."""

from __future__ import annotations

from datetime import timedelta

from lanstage_kit.ui import notice
from starlette.requests import Request
from starlette.responses import PlainTextResponse, RedirectResponse, Response
from starlette.routing import Route

from .alert_pages import Names, PlatformSession
from .alert_views import STACK
from .fix_actions import FixActions
from .fix_store import FixRow, switch_on
from .fix_views import FIXES, SHOWS, fixes_view, log_lines
from .pages import page, part_name

DAY = timedelta(hours=24)


async def day_of_fixes(actions: FixActions) -> list[tuple[str, FixRow]]:
    """Every fix of the last 24 h, newest first, with the event it was in ("" for the stack)."""
    since = actions.alerts.clock() - DAY
    rows = [("", r) for r in await actions.engine.store.log(None, since)]
    live = await actions.alerts.others.live()
    for tenant in await actions.alerts.store.alert_tenants():
        name = live[tenant].name if tenant in live else tenant
        rows += [(name, r) for r in await actions.engine.store.log(tenant, since)]
    return sorted(rows, key=lambda x: x[1].at, reverse=True)


def fix_pages(
    actions: FixActions | None, platform: PlatformSession, names_of: Names
) -> list[Route]:
    if actions is None:
        return []

    async def fixes_page(request: Request) -> Response:
        session = await platform(request)
        show = request.query_params.get("show", "all")
        show = show if show in dict(SHOWS) else "all"
        switches = await actions.engine.store.switches()
        on = {k: switch_on(switches, k) for k in ("reload_stuck_screen", "reconnect_bot")}
        parts_on = {p: switch_on(switches, "restart_down_part", p) for p in sorted(actions.parts())}
        rows = await day_of_fixes(actions)
        people = {r.actor_user_id for _, r in rows if r.actor_user_id}
        saved = notice("ok", "Saved.") if request.query_params.get("saved") else ""
        body = saved + fixes_view(on, parts_on, rows, show, await names_of(people))
        return await page(
            request,
            "Fixes",
            body,
            session=session,
            current="fixes",
            description_html="What may run by itself, and everything that ran, by whom.",
        )

    async def rule_save(request: Request) -> Response:
        session = await platform(request)
        form = await request.form()
        part = str(form.get("part") or "") or None
        await actions.set_switch(
            session.user_id, request.path_params["rule"], part, form.get("on") == "1"
        )
        back = f"{STACK}?saved=1" if part else f"{FIXES}?saved=1"
        return RedirectResponse(back, status_code=303)

    async def logs_page(request: Request) -> Response:
        session = await platform(request)
        part = request.path_params["part"]
        lines = await actions.logs(session.user_id, part)
        if request.query_params.get("download"):
            text = "".join(f"{x.get('at') or ''} {x.get('text') or ''}\n" for x in lines)
            disposition = f'attachment; filename="{part}-last-{len(lines)}-lines.txt"'
            return PlainTextResponse(text, headers={"content-disposition": disposition})
        return await page(
            request,
            f"{part_name(part)} · logs",
            log_lines(part, lines),
            session=session,
            current="stack",
            description_html="Its last 200 lines, newest last.",
            crumb=(STACK, "Stack health"),
        )

    return [
        Route("/fixes", fixes_page, methods=["GET"]),
        Route("/fixes/rules/{rule}", rule_save, methods=["POST"]),
        Route("/stack/parts/{part}/logs", logs_page, methods=["GET"]),
    ]
