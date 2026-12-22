"""The superadmin's Stack health (plan-stack-health) on the superadmin hostname: the page, its live
parts, and "Alerts on until …" (D25) with its dialog. Its incidents' pages and actions are
alert_pages.py's, shared with Health."""

from __future__ import annotations

from collections.abc import Iterable
from datetime import UTC, timedelta

from lanstage_kit.ui import notice
from starlette.requests import Request
from starlette.responses import HTMLResponse, RedirectResponse, Response
from starlette.routing import Route

from .alert_api import bad, platform_alerts, set_alerts_until
from .alert_engine import AlertEngine
from .alert_pages import SCRIPT, Names, PlatformSession, delivery_of, people
from .alert_views import STACK, check_now
from .fix_actions import ConfirmRequired, FixActions
from .fix_store import switch_on
from .fix_views import card_actions, restart_dialog, restarts_today
from .health import HealthWatch
from .pages import BASE, page
from .stack_views import alerts_dialog, alerts_row, parts, platform_incidents, summary

DAY = timedelta(hours=24)
UNTIL_SCRIPT = f'<script src="{BASE}/static/alerts-until.js" defer></script>'


def until_choice(picked: Iterable[str], day: str, shown: str, off: bool) -> str:
    """The day "Alerts on until …" is set to: a day typed into the field (not the one it was
    drawn with, `shown`) first, else the picked chip, else the field's; Turn off clears it."""
    if off:
        return ""
    if day and day != shown:
        return day
    return next((v for v in picked if v), day)


def stack_pages(
    engine: AlertEngine,
    platform_session: PlatformSession,
    watch: HealthWatch,
    names_of: Names,
    fixes: FixActions | None = None,
) -> list[Route]:
    async def acts() -> dict[str, str]:
        """Each part's Logs, Restart… and its switch (sheet 06 A), when the sidecar is there."""
        if fixes is None:
            return {}
        now = engine.clock()
        store = fixes.engine.store
        rows = await store.log(None, now - DAY)
        switches = await store.switches()
        return {
            p: card_actions(
                p, restarts_today(rows, p, now), switch_on(switches, "restart_down_part", p)
            )
            for p in fixes.parts()
        }

    async def sections() -> tuple[str, str]:
        """(the summary line, the rest): what health.js swaps every 10 s."""
        now = engine.clock()
        opened = sorted(
            (await engine.store.open_incidents(None)).values(), key=lambda i: i.opened_at
        )
        check = await watch.current()
        live = len(await engine.others.live())
        until = (await platform_alerts(engine))["alerts_until"]
        rest = (
            platform_incidents(
                opened, now, await names_of(people(opened)), await delivery_of(engine, None, opened)
            )
            + parts(check, acts=await acts())
            + alerts_row(until, live)
        )
        return summary(check, live, until), rest

    async def stack_page(request: Request, dialog: bool = False, over: str = "") -> Response:
        session = await platform_session(request)
        if request.query_params.get("check") == "now":
            await watch.check()
            return RedirectResponse(STACK, status_code=303)
        said, rest = await sections()
        saved = notice("ok", "Saved.") if request.query_params.get("saved") else ""
        body = saved + rest + f'<div data-lanstage-live-src="{STACK}/live" hidden></div>' + SCRIPT
        if dialog:
            state = await platform_alerts(engine)
            opened = (await engine.store.open_incidents(None)).values()
            not_sent = [i for i in opened if i.told_at is None]
            today = engine.clock().astimezone(UTC).date()
            body += alerts_dialog(today, state["alerts_until"], not_sent) + UNTIL_SCRIPT
        body += over
        return await page(
            request,
            "Stack health",
            body,
            session=session,
            current="stack",
            description_html=said,
            actions=check_now(STACK),
        )

    async def live_page(request: Request) -> Response:
        await platform_session(request)
        return HTMLResponse("".join(await sections()))

    async def dialog_page(request: Request) -> Response:
        return await stack_page(request, dialog=True)

    async def switch_save(request: Request) -> Response:
        session = await platform_session(request)
        form = await request.form()
        day = until_choice(
            (str(v) for v in form.getlist("alerts_until")),
            str(form.get("alerts_until_day") or ""),
            str(form.get("alerts_until_shown") or ""),
            bool(form.get("off")),
        )
        if not day and not form.get("off"):
            # Only Turn off turns it off: Turn on with the day emptied changes nothing.
            raise bad("alerts_until: pick a day to turn alerts on until")
        await set_alerts_until(engine, session.user_id, day)
        return RedirectResponse(f"{STACK}?saved=1", status_code=303)

    async def restart_page(request: Request) -> Response:
        assert fixes is not None
        await platform_session(request)
        part = request.path_params["part"]
        return await stack_page(request, over=restart_dialog(part, await fixes.guard(part)))

    async def restart_save(request: Request) -> Response:
        assert fixes is not None
        session = await platform_session(request)
        part = request.path_params["part"]
        typed = str((await request.form()).get("confirm") or "") or None
        try:
            await fixes.restart(session.user_id, part, typed)
        except ConfirmRequired as e:
            failed = f"Type {part} to restart it while an event is live." if typed else ""
            return await stack_page(request, over=restart_dialog(part, e.work, failed))
        return RedirectResponse(f"{STACK}?saved=1", status_code=303)

    restart = (
        [
            Route("/stack/parts/{part}/restart", restart_page, methods=["GET"]),
            Route("/stack/parts/{part}/restart", restart_save, methods=["POST"]),
        ]
        if fixes
        else []
    )
    return [
        *restart,
        Route("/stack", stack_page),
        Route("/stack/live", live_page),
        Route("/stack/alerts", dialog_page, methods=["GET"]),
        Route("/stack/alerts", switch_save, methods=["POST"]),
    ]
