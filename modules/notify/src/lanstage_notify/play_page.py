"""The hub's Play tab: `/notify/play` (Caddy strips `/notify`; L1, D10, #948).

Server-rendered from the tournament's reads as the person (hub.HubReader.tournament_play), so it
holds no data of its own (contracts/notify.md, The hub). The tournament's flag off leaves the page
saying so; the tournament not answering leaves a page that says it could not load, never an error.
"""

from __future__ import annotations

from lanstage_kit import ui
from lanstage_kit.web_security import event_page_csp, new_nonce
from starlette.requests import Request
from starlette.responses import HTMLResponse, Response
from starlette.routing import Route

from . import play_views as views
from .access import tenant_of
from .deps import deps
from .hub_frame import hub_bar, viewer
from .language import lang, say, speak
from .web import CSS, event_of


async def show(request: Request) -> Response:
    ctx = tenant_of(request)
    d = deps(request)
    session = await viewer(request)
    await speak(request, session)
    if ctx["flags"].get("tournament.enabled", True) is False:
        card = views.off()
    elif d.hub is None:
        card = views.down()
    else:
        read = await d.hub.tournament_play(
            request.headers.get("host", ""), request.headers.get("cookie")
        )
        state = read.get("state")
        card = (
            views.page(read, ctx["time_zone"])
            if state == "ok"
            else views.not_a_member()
            if state == "not_a_member"
            else views.down()
            if state == "down"
            else views.signed_out()
        )
    event = await event_of(request)
    bar = hub_bar(request, current="play", back="/notify/play", session=session, event=event)
    doc = ui.front_page(
        say("play.title"),
        card,
        event=event,
        css=CSS,
        surface="hub",
        bar=bar,
        poster=False,
        lang=lang(),
    )
    response = HTMLResponse(doc)
    host = (request.url.hostname or "").lower()
    response.headers["content-security-policy"] = event_page_csp(new_nonce(), host, page="sign_in")
    # Where to go changes by the minute and is the person's own: never cached.
    response.headers["cache-control"] = "no-store"
    return response


ROUTES = [Route("/play", show, methods=["GET"])]
