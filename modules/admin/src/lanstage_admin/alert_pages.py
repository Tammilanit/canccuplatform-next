"""Health's pages for event crew (sheets 02 and 03, plan-alert-settings: Now, History, an
incident and its Mute sheet, Alert settings), and the incident pages and actions Stack health
shares (stack_pages.py). Forms post here and come back with `?saved=1`; the JSON API is
alert_api.py."""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Iterable
from datetime import datetime, time
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from lanstage_kit import KitError, require_tenant
from lanstage_kit.rights import Session
from lanstage_kit.ui import time_label
from starlette.requests import Request
from starlette.responses import HTMLResponse, RedirectResponse, Response
from starlette.routing import Route

from .alert_api import PAGE, mute_for, save_settings
from .alert_delivery import shown
from .alert_detail_views import (
    FILTER_KINDS,
    Row,
    history_list,
    incident_detail,
    mute_sheet,
    older_link,
)
from .alert_detail_views import heading as incident_heading
from .alert_engine import AlertEngine, mute_until
from .alert_rules import Incident
from .alert_settings import DEFAULTS, KEYS, values_of
from .alert_settings_view import alert_rows, window_line
from .alert_store import Scope
from .alert_views import (
    HEALTH,
    STACK,
    Counts,
    check_now,
    counts,
    event_parts,
    health_tabs,
    may_act,
    muted_and_fixed,
    needs_you,
    platform_band,
    platform_word,
)
from .alert_webhook_page import webhook_section
from .alert_webhook_store import status as webhook_status
from .fix_actions import FixActions
from .forms import from_form
from .health import EVERY_SECONDS, HealthWatch
from .pages import BASE, event_of, page
from .service import Service
from .settings_form import failure, settings_form

Need = Callable[[Request, str], Awaitable[Session]]
PlatformSession = Callable[[Request], Awaitable[Session]]
Names = Callable[[Iterable[str]], Awaitable[dict[str, str]]]
SCRIPT = f'<script src="{BASE}/static/health.js" defer></script>'
# The page rule wants a line under the title (decision 8); "Last check" sits by Check now.
NOW_SAYS = "What needs the crew now, and how each of this event's parts is."


def people(incidents: Iterable[Incident], more: Iterable[str] = ()) -> set[str]:
    ids = set(more)
    for inc in incidents:
        ids |= {str(t["actor_user_id"]) for t in inc.timeline if t.get("actor_user_id")}
        if inc.acked_by:
            ids.add(inc.acked_by)
    return ids


async def delivery_of(
    engine: AlertEngine, scope: Scope, incidents: Iterable[Incident]
) -> dict[str, str | None]:
    """Each incident's `delivery` (admin.md, Alert delivery), for its "Not delivered" line."""
    rows = await engine.deliveries.newest(scope, [i.id for i in incidents])
    return {incident: shown(row) for incident, row in rows.items()}


def last_check(last: datetime | None, zone: str) -> str:
    """ "Last check HH:MM:SS / every 10 s" beside Check now, as frame 02 draws it (#1591)."""
    said = f"Last check {_local(last, zone):%H:%M:%S}" if last else "The first check is running"
    return (
        '<span class="lanstage-last-check lanstage-hide-phone" data-lanstage-live="last-check">'
        f"<span>{said}</span><span>every {EVERY_SECONDS} s</span></span>"
    )


def _local(at: datetime, zone: str) -> datetime:
    try:
        return at.astimezone(ZoneInfo(zone))
    except (ZoneInfoNotFoundError, ValueError):
        return at.astimezone(ZoneInfo("UTC"))


def midnight(now: datetime, zone: str) -> datetime:
    """The start of the event's day: "today" on Now and History."""
    local = _local(now, zone)
    return datetime.combine(local.date(), time(0), tzinfo=local.tzinfo)


Where = Callable[[Request, str], Awaitable[tuple[Scope, str, Session, str]]]


# Who may run an incident's typed actions; a part's restart is the superadmin's (Stack health).
FIX_RIGHTS = {"screen": "screen.devices.write", "bot": "admin.rights.write"}


def where_of(need: Need, platform_session: PlatformSession) -> Where:
    async def where(request: Request, right: str) -> tuple[Scope, str, Session, str]:
        """(scope, the pages' base, the session, the time zone): the event's on its hostname,
        the platform's under /stack on the superadmin hostname."""
        if request.url.path.startswith("/stack"):
            return None, STACK, await platform_session(request), "UTC"
        session = await need(request, right)
        event = await event_of(request)
        return require_tenant(), HEALTH, session, event.time_zone if event else "UTC"

    return where


def alert_pages(
    engine: AlertEngine,
    service: Service,
    need: Need,
    platform_session: PlatformSession,
    watch: HealthWatch,
    event_zone: Callable[[str], Awaitable[str]],
    event_flags: Callable[[str], Awaitable[dict[str, bool]]],
    names_of: Names,
    fixes: FixActions | None = None,
) -> list[Route]:
    where = where_of(need, platform_session)

    async def now_parts(request: Request) -> tuple[str, str, str]:
        """(the platform band, the rest, "Last check"): what health.js swaps every 10 s."""
        scope, base, session, zone = await where(request, "admin.health.read")
        assert scope is not None
        now = engine.clock()
        can = may_act(session)
        opened = sorted(
            (await engine.store.open_incidents(scope)).values(), key=lambda i: i.opened_at
        )
        muted = [i for i in opened if i.muted_until and i.muted_until > now]
        needing = [i for i in opened if i not in muted]
        day = midnight(now, zone)
        back = await engine.store.incidents(scope, closed=True, before=None, limit=PAGE)
        fixed = [i for i in back if i.closed_at and i.closed_at >= day and not i.acked_at]
        mutes = await engine.store.mutes(scope, now)
        names = await names_of(people([*opened, *fixed], (m.by for m in mutes.values() if m.by)))
        check = await watch.current()
        flags = await event_flags(scope)
        word = platform_word(check, flags)
        storage = await engine.others.storage(scope)
        rest = (
            counts(Counts(len(needing), len(muted), len(fixed), word))
            + needs_you(
                needing, base, now, zone, names, await delivery_of(engine, scope, needing), can
            )
            + event_parts(await engine.store.facts(scope), word, flags, check, storage)
            + muted_and_fixed(muted, fixed, base, zone, names, mutes, can)
        )
        return platform_band(word), rest, last_check(check.at if check else None, zone)

    async def now_page(request: Request) -> Response:
        _, base, session, _ = await where(request, "admin.health.read")
        # "Check now" checks at once, then the plain page, so a reload reads the watch's check.
        if request.query_params.get("check") == "now":
            await watch.check()
            return RedirectResponse(base, status_code=303)
        live = f'<div data-lanstage-live-src="{base}/live" hidden></div>'
        band, rest, said = await now_parts(request)
        return await page(
            request,
            "Health",
            band + health_tabs("now") + rest + live + SCRIPT,
            session=session,
            current="health",
            description_html=NOW_SAYS,
            actions=said + check_now(base),
        )

    async def live_page(request: Request) -> Response:
        return HTMLResponse("".join(await now_parts(request)))

    async def history_page(request: Request) -> Response:
        scope, _, session, zone = await where(request, "admin.health.read")
        assert scope is not None
        now = engine.clock()
        shown = request.query_params.get("show", "today")
        shown = shown if shown in FILTER_KINDS else "today"
        raw = request.query_params.get("before")
        try:
            before = datetime.fromisoformat(raw) if raw else None
        except ValueError:
            before = None
        more = ""
        if shown == "today":
            day = midnight(now, zone)

            def today(found: list[Incident]) -> list[Incident]:
                return [i for i in found if (i.closed_at or now) >= day]

            mine = today(await engine.store.incidents(scope, closed=None, before=None, limit=100))
            theirs = today(await engine.store.incidents(None, closed=None, before=None, limit=100))
            rows = [Row(i, False) for i in mine] + [Row(i, True) for i in theirs]
            rows.sort(key=lambda r: r.inc.opened_at, reverse=True)
        else:
            platform = shown == "platform"
            found = await engine.store.incidents(
                None if platform else scope,
                closed=None,
                before=before,
                limit=PAGE,
                kinds=FILTER_KINDS[shown],
                before_id=request.query_params.get("before_id") or None,
            )
            rows = [Row(i, platform) for i in found]
            if len(found) == PAGE:
                more = older_link(shown, found[-1])
        names = await names_of(people(r.inc for r in rows if not r.platform))
        body = health_tabs("history") + history_list(rows, shown, now, zone, names, more)
        return await page(
            request,
            "Health",
            body,
            session=session,
            current="health",
            description_html="Every incident this event had, newest first.",
        )

    async def incident_body(request: Request, sheet: bool) -> Response:
        scope, base, session, zone = await where(request, "admin.health.read")
        inc = await engine.store.incident(scope, request.path_params["id"])
        if inc is None:
            raise KitError("No such incident.", status=404, code="not_found")
        can = may_act(session)
        if fixes is not None and scope is None:
            # Only a part the sidecar may touch: screen's render pool, admin, or a part health
            # no longer reports would answer Logs and Restart with 404 `not_a_part`.
            if (
                inc.subject.startswith("part:")
                and inc.subject.removeprefix("part:") in fixes.parts()
            ):
                can.add("part")
        elif fixes is not None:
            can |= {w for w, r in FIX_RIGHTS.items() if session.superadmin or session.has(r)}
        now = engine.clock()
        names = await names_of(people([inc]))
        delivery = (await delivery_of(engine, scope, [inc])).get(inc.id)
        body = incident_detail(inc, base, now, zone, names, can, delivery)
        if sheet and "mute" in can and inc.closed_at is None:
            ends = time_label(mute_until("1h", now, zone, None), zone)
            # "Until the event ends" only when it can (mute_until): a live event's end ahead.
            live = (await engine.others.live()).get(scope) if scope else None
            ahead = live is not None and live.ends_at is not None and live.ends_at > now
            body += mute_sheet(inc, f"{base}/incidents/{inc.id}", ends, ahead)
        return await page(
            request,
            inc.title(),
            body,
            session=session,
            current="health" if scope else "stack",
            description_html=incident_heading(inc, now, zone, names),
            crumb=(base, "Stack health" if scope is None else "Health"),
        )

    async def incident_page(request: Request) -> Response:
        return await incident_body(request, sheet=False)

    async def mute_page(request: Request) -> Response:
        return await incident_body(request, sheet=True)

    async def fix(request: Request, action: str) -> Response:
        """An incident's typed action (D11): Reload or Identify its screen, Reconnect the bot."""
        word = "bot" if action == "reconnect" else "screen"
        scope, base, session, _ = await where(request, FIX_RIGHTS[word])
        inc = await engine.store.incident(scope, request.path_params["id"])
        if fixes is None or scope is None or inc is None or not inc.subject.startswith(word):
            raise KitError("Not found.", status=404, code="not_found")
        if word == "bot":
            await fixes.reconnect(scope, session.user_id)
        else:
            device = inc.subject.removeprefix("screen:")
            await fixes.screen(scope, session.user_id, device, action, inc.name or device)
        return RedirectResponse(f"{base}/incidents/{inc.id}?saved=1", status_code=303)

    async def act(request: Request) -> Response:
        action = request.path_params["action"]
        if action in ("reload", "identify", "reconnect"):
            return await fix(request, action)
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
        try:
            if action == "ack":
                await engine.ack(scope, incident_id, session.user_id, note)
            elif action == "mute":
                choice = form.get("for")
                await mute_for(
                    engine, event_zone, scope, incident_id, choice, session.user_id, note
                )
            else:
                await engine.mute(scope, incident_id, None, session.user_id, None)
        except KitError as exc:
            if exc.code != "incident_closed":
                raise
            # It came back while the page was open: the page now says so, with no buttons.
            return RedirectResponse(f"{base}/incidents/{incident_id}", status_code=303)
        return RedirectResponse(f"{base}/incidents/{incident_id}?saved=1", status_code=303)

    def declared() -> list:  # type: ignore[type-arg]
        return [s for s in service.declarations.get("admin", []) if s.key in KEYS]

    async def alerts_page(request: Request, failed: str = "", status: int = 200) -> Response:
        session = await need(request, "admin.health.read")
        version, stored = await service.store.get_settings("admin")
        event = await event_of(request)
        tenant = require_tenant()
        quiet = await engine.others.quiet(tenant)
        state = event.status if event else "draft"
        values = {**DEFAULTS, **values_of(stored)}
        fields = alert_rows(declared(), values, values) + window_line(
            await engine.in_window(tenant), state, quiet
        )
        form = settings_form(
            declared(),
            [],
            values,
            values,
            version,
            f"{HEALTH}/alerts",
            saved=bool(request.query_params.get("saved")),
            failed=failed,
            body=fields,
        )
        kept = webhook_status(await engine.webhooks.store.get(tenant))
        read = engine.bot_purposes
        host = request.headers.get("host", "").split(":")[0]
        targets = None if read is None else await read(host, request.headers)
        set_by = (await names_of([kept["set_by"]])).get(kept["set_by"]) if kept["set"] else None
        where_to = webhook_section(
            kept,
            session.has("admin.integrations.write"),
            request.query_params.get("webhook", ""),
            targets,
            set_by,
        )
        # The plan's order: where alerts go, then what alerts.
        body = health_tabs("alerts") + f'<div class="lanstage-form-page">{where_to}{form}</div>'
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
        try:
            version = int(str(form.get("settings_version", "")))
            values = from_form(declared(), form)
            await save_settings(engine, service, session.user_id, version, values)
        except ValueError:
            return await alerts_page(request, "The form was out of date: try again.", 400)
        except KitError as exc:
            return await alerts_page(request, failure(declared(), exc), exc.status)
        return RedirectResponse(f"{HEALTH}/alerts?saved=1", status_code=303)

    routes = []
    for base in ("/health-view", "/stack"):
        routes += [
            Route(f"{base}/incidents/{{id}}", incident_page, methods=["GET"]),
            Route(f"{base}/incidents/{{id}}/mute", mute_page, methods=["GET"]),
            Route(f"{base}/incidents/{{id}}/{{action}}", act, methods=["POST"]),
        ]
    return [
        *routes,
        Route("/health-view", now_page),
        Route("/health-view/live", live_page),
        Route("/health-view/history", history_page),
        Route("/health-view/alerts", alerts_page, methods=["GET"]),
        Route("/health-view/alerts", alerts_save, methods=["POST"]),
    ]
