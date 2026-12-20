"""Health's pages for event crew (sheets 02 and 03: Now, History, an incident, Alert settings)
and the superadmin's Stack health (plan-stack-health), over the alert engine and the watch's
checks. Forms post here and come back with `?saved=1`; the JSON API is alert_api.py."""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Iterable
from datetime import UTC, datetime, timedelta

from lanstage_kit import KitError, require_tenant
from lanstage_kit.rights import Session
from lanstage_kit.ui import esc, icon, notice
from starlette.requests import Request
from starlette.responses import HTMLResponse, RedirectResponse, Response
from starlette.routing import Route

from .alert_api import PAGE, mute_for, platform_alerts, save_settings, set_alerts_until
from .alert_engine import AlertEngine
from .alert_rules import Incident
from .alert_settings import DEFAULTS, GROUP, KEYS, values_of
from .alert_store import Scope
from .alert_views import (
    HEALTH,
    STACK,
    event_parts,
    health_tabs,
    history_list,
    incident_detail,
    muted_panel,
    needs_you,
    platform_word,
    tiles,
    window_line,
)
from .forms import from_form
from .health import HealthWatch
from .health_view import health_live
from .pages import BASE, event_of, page
from .service import Service
from .settings_form import failure, settings_form

Need = Callable[[Request, str], Awaitable[Session]]
PlatformSession = Callable[[Request], Awaitable[Session]]
Names = Callable[[Iterable[str]], Awaitable[dict[str, str]]]
SCRIPT = f'<script src="{BASE}/static/health.js" defer></script>'


def _people(incidents: Iterable[Incident]) -> set[str]:
    ids = set()
    for inc in incidents:
        ids |= {str(t["actor_user_id"]) for t in inc.timeline if t.get("actor_user_id")}
        if inc.acked_by:
            ids.add(inc.acked_by)
    return ids


def _check_now(base: str) -> str:
    return (
        f'<a class="lanstage-button lanstage-button--secondary" href="{base}?check=now">'
        f"{icon('refresh')}Check now</a>"
    )


def alert_pages(
    engine: AlertEngine,
    service: Service,
    need: Need,
    platform_session: PlatformSession,
    watch: HealthWatch,
    event_zone: Callable[[str], Awaitable[str]],
    event_flags: Callable[[str], Awaitable[dict[str, bool]]],
    names_of: Names,
) -> list[Route]:
    async def where(request: Request, right: str) -> tuple[Scope, str, Session, str]:
        """(scope, the pages' base, the session, the time zone): the event's on its hostname,
        the platform's under /stack on the superadmin hostname."""
        if request.url.path.startswith("/stack"):
            return None, STACK, await platform_session(request), "UTC"
        session = await need(request, right)
        event = await event_of(request)
        return require_tenant(), HEALTH, session, event.time_zone if event else "UTC"

    async def now_parts(request: Request) -> str:
        """What health.js swaps every 10 s: the tiles, Needs you, the parts and the muted."""
        scope, base, _, zone = await where(request, "admin.health.read")
        now = engine.clock()
        opened = sorted(
            (await engine.store.open_incidents(scope)).values(), key=lambda i: i.opened_at
        )
        muted = [i for i in opened if i.muted_until and i.muted_until > now]
        needing = [i for i in opened if i not in muted]
        day = now - timedelta(hours=24)
        back = await engine.store.incidents(scope, closed=True, before=None, limit=PAGE)
        names = await names_of(_people(opened))
        tiles_html = tiles(
            [
                (" lanstage-stat--down" if needing else "", len(needing), "Needs you"),
                ("", len(muted), "Muted"),
                ("", sum(1 for i in back if i.closed_at and i.closed_at > day), "Back today"),
            ]
        )
        check = await watch.current()
        if scope is None:
            parts = health_live(check, zone)
        else:
            parts = event_parts(
                await engine.store.facts(scope), platform_word(check, await event_flags(scope))
            )
        return (
            tiles_html
            + f'<div data-lanstage-live="needs">{needs_you(needing, base, now, zone, names)}</div>'
            + parts
            + f'<div data-lanstage-live="muted">{muted_panel(muted, base, zone)}</div>'
        )

    async def now_page(request: Request) -> Response:
        scope, base, session, _ = await where(request, "admin.health.read")
        # "Check now" checks at once, then the plain page, so a reload reads the watch's check.
        if request.query_params.get("check") == "now":
            await watch.check()
            return RedirectResponse(base, status_code=303)
        live = f'<div data-lanstage-live-src="{base}/live" hidden></div>'
        if scope is None:
            body = await platform_switch(request) + await now_parts(request) + live + SCRIPT
            return await page(
                request,
                "Stack health",
                body,
                session=session,
                current="health",
                description_html="Every part of the platform, and its incidents.",
                actions=_check_now(base),
            )
        body = health_tabs("now") + await now_parts(request) + live + SCRIPT
        return await page(
            request,
            "Health",
            body,
            session=session,
            current="health",
            description_html="What needs you now, and this event's own parts.",
            actions=_check_now(base),
        )

    async def live_page(request: Request) -> Response:
        return HTMLResponse(await now_parts(request))

    async def history_page(request: Request) -> Response:
        scope, base, session, zone = await where(request, "admin.health.read")
        raw = request.query_params.get("before")
        try:
            before = datetime.fromisoformat(raw) if raw else None
        except ValueError:
            before = None
        found = await engine.store.incidents(scope, closed=True, before=before, limit=PAGE)
        more = ""
        if len(found) == PAGE:
            more = f"{base}/history?before={found[-1].opened_at.isoformat()}"
        names = await names_of(_people(found))
        body = health_tabs("history") + history_list(found, base, zone, names, more)
        return await page(
            request,
            "Health",
            body,
            session=session,
            current="health",
            description_html="Every incident this event had, newest first.",
        )

    async def incident_page(request: Request) -> Response:
        scope, base, session, zone = await where(request, "admin.health.read")
        inc = await engine.store.incident(scope, request.path_params["id"])
        if inc is None:
            raise KitError("No such incident.", status=404, code="not_found")
        can = (
            {"ack", "mute"}
            if session.superadmin
            else {
                word
                for word, right in (("ack", "admin.alerts.ack"), ("mute", "admin.alerts.mute"))
                if session.has(right)
            }
        )
        body = incident_detail(inc, base, engine.clock(), zone, await names_of(_people([inc])), can)
        return await page(
            request,
            inc.title(),
            body,
            session=session,
            current="health",
            description_html="What happened, what still works and what to check.",
            crumb=(base, "Stack health" if scope is None else "Health"),
        )

    async def act(request: Request) -> Response:
        action = request.path_params["action"]
        right = {
            "ack": "admin.alerts.ack",
            "mute": "admin.alerts.mute",
            "unmute": "admin.alerts.mute",
        }.get(action)
        if right is None:
            raise KitError("Not found.", status=404, code="not_found")
        scope, base, session, _ = await where(request, right)
        form = await request.form()
        note = str(form.get("note") or "")[:500] or None
        incident_id = request.path_params["id"]
        if action == "ack":
            await engine.ack(scope, incident_id, session.user_id, note)
        elif action == "mute":
            choice = form.get("for")
            await mute_for(engine, event_zone, scope, incident_id, choice, session.user_id, note)
        else:
            await engine.mute(scope, incident_id, None, session.user_id, None)
        return RedirectResponse(f"{base}/incidents/{incident_id}?saved=1", status_code=303)

    def alerts_form(stored: dict[str, object], version: int, *, saved: bool, failed: str) -> str:
        declared = [s for s in service.declarations.get("admin", []) if s.key in KEYS]
        groups = [g for g in service.groups.get("admin", []) if g.id == GROUP]
        values = {**DEFAULTS, **stored}
        return settings_form(
            declared,
            groups,
            values,
            values,
            version,
            f"{HEALTH}/alerts",
            saved=saved,
            failed=failed,
        )

    async def alerts_page(request: Request, failed: str = "", status: int = 200) -> Response:
        session = await need(request, "admin.health.read")
        version, stored = await service.store.get_settings("admin")
        event = await event_of(request)
        tenant = require_tenant()
        quiet = await engine.others.quiet(tenant)
        # The engine's own reading of "live" (tenants' live list), so the line agrees with what
        # is sent; the event's status only names what it is otherwise.
        state = (
            "live"
            if tenant in await engine.others.live()
            else (event.status if event and event.status != "live" else "draft")
        )
        body = (
            health_tabs("alerts")
            + window_line(await engine.in_window(tenant), state, quiet)
            + alerts_form(
                values_of(stored),
                version,
                saved=bool(request.query_params.get("saved")),
                failed=failed,
            )
        )
        return await page(
            request,
            "Health",
            body,
            status,
            session=session,
            current="health",
            description_html="What alerts the crew, and how soon.",
        )

    async def alerts_save(request: Request) -> Response:
        session = await need(request, "admin.alerts.write")
        form = await request.form()
        declared = [s for s in service.declarations.get("admin", []) if s.key in KEYS]
        try:
            version = int(str(form.get("settings_version", "")))
            values = from_form(declared, form)
            await save_settings(engine, service, session.user_id, version, values)
        except ValueError:
            return await alerts_page(request, "The form was out of date: try again.", 400)
        except KitError as exc:
            return await alerts_page(request, failure(declared, exc), exc.status)
        return RedirectResponse(f"{HEALTH}/alerts?saved=1", status_code=303)

    async def platform_switch(request: Request) -> str:
        """D25: "Alerts on until …", for test days between events; at most 14 days ahead."""
        state = await platform_alerts(engine)
        today = engine.clock().astimezone(UTC).date()
        chips = "".join(
            f'<button class="lanstage-chip" type="submit" name="alerts_until" '
            f'value="{(today + timedelta(days=n)).isoformat()}">{label}</button>'
            for n, label in ((1, "Tomorrow"), (3, "3 days"), (7, "7 days"), (14, "14 days"))
        )
        until = state["alerts_until"]
        said = (
            f"Alerts are on until the end of {esc(until)} (UTC)."
            if until
            else "Platform alerts are sent while an event is live."
        )
        clear = (
            '<button class="lanstage-button lanstage-button--secondary lanstage-button--sm" '
            'type="submit" name="alerts_until" value="">Turn off</button>'
            if until
            else ""
        )
        saved = notice("ok", "Saved.") if request.query_params.get("saved") else ""
        return (
            f'{saved}<section class="lanstage-card"><h2 class="lanstage-card__title">'
            f'Alerts on until …</h2><p class="lanstage-card__desc">{said}</p>'
            f'<form method="post" action="{STACK}/alerts" class="lanstage-chips">{chips}'
            f'<input class="lanstage-input" type="date" name="alerts_until" '
            f'min="{today.isoformat()}" max="{(today + timedelta(days=14)).isoformat()}" '
            f'aria-label="Until a day"><button class="lanstage-button lanstage-button--sm" '
            f'type="submit">Set</button>{clear}</form></section>'
        )

    async def platform_switch_save(request: Request) -> Response:
        session = await platform_session(request)
        form = await request.form()
        # The date input posts alongside a chip: the pressed chip's value comes first.
        picked = [str(v) for v in form.getlist("alerts_until")]
        await set_alerts_until(engine, session.user_id, next((v for v in picked if v), ""))
        return RedirectResponse(f"{STACK}?saved=1", status_code=303)

    routes = []
    for base in ("/health-view", "/stack"):
        routes += [
            Route(base, now_page),
            Route(f"{base}/live", live_page),
            Route(f"{base}/incidents/{{id}}", incident_page, methods=["GET"]),
            Route(f"{base}/incidents/{{id}}/{{action}}", act, methods=["POST"]),
        ]
    return [
        *routes,
        Route("/health-view/history", history_page),
        Route("/health-view/alerts", alerts_page, methods=["GET"]),
        Route("/health-view/alerts", alerts_save, methods=["POST"]),
        Route("/stack/alerts", platform_switch_save, methods=["POST"]),
    ]
