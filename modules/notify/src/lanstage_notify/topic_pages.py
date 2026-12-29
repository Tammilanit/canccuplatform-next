"""Notifications in plain words (#782 part C, plan D12, sheet 01): one sentence on what the page
is for, then each kind of notification with an example of what a phone shows and one switch.
Advanced (topic_advanced.py) keeps every other setting.

A switch posts only `enabled` (`only=enabled`) with the values the page showed, so it never
writes a channel or a parameter back, nor turns `enabled` into the event's own value over admin's
setting `topics` when nothing changed (config.effective)."""

from __future__ import annotations

import itertools
import json
from datetime import date
from typing import Any
from zoneinfo import ZoneInfo

from lanstage_kit import VersionConflict
from lanstage_kit.ui import empty_state, icon, info_tip, status_chip
from lanstage_kit.ui import notice as ui_notice
from starlette.requests import Request
from starlette.responses import Response
from starlette.routing import Route

from .access import TOPICS_WRITE, tenant_of
from .config import configured, settings_ready, write_config
from .crew_test import tested_words
from .deps import deps
from .examples import example_for
from .health_box import box_for
from .registry import bad, not_found
from .topic_advanced import origin, shown_channels, shown_values
from .web import (
    TOPICS,
    esc,
    hidden,
    notice,
    page,
    page_session,
    redirect,
    writer_session,
)

_SWITCHES = itertools.count(1)

DESCRIPTION = (
    "Choose what attendees can be notified about."
    " Each person picks which of these they want in their hub."
)
NOTICES = {
    "saved": "Saved.",
    "unchanged": "Nothing to save: no value changed.",
    "removed": "Removed, with people's choices for it.",
}
CREW_TEST = (
    f'<form method=post action="{TOPICS}/crew-test" class="lanstage-notify-actions">'
    '<button class="lanstage-button lanstage-button--secondary">Send a test to the crew</button>'
    + info_tip(
        "Goes to everyone with an organiser or crew role, never to attendees: to tell everyone,"
        " announce it."
    )
    + "</form>"
)
SWITCH_TIP = (
    "On: people can choose this kind in their hub. Off: nobody at this event gets it, and"
    " people's own choices are kept for when it is on again."
)


def _switch_form(found: dict[str, Any], *, enabled: bool, undo: bool = False) -> str:
    """The form one kind's switch saves through; Undo is the same form, sending the old value."""
    config = found["config"]
    key = found["topic_type"]["key"]
    values = {"config_version": config["config_version"], "shown": shown_values(config)}
    fields = hidden(values | {"only": "enabled"})
    if undo:
        on = '<input type=hidden name=enabled value="on">' if enabled else ""
        return (
            f'<form method=post action="{TOPICS}/{esc(key)}" class="lanstage-notify-undo">{fields}'
            f'{on}<button class="lanstage-button lanstage-button--secondary">Undo</button></form>'
        )
    return (
        f'<form method=post action="{TOPICS}/{esc(key)}" class="lanstage-notify-switchform">'
        f"{fields}{_head_switch(found['topic_type']['title'], enabled)}"
        '<button class="lanstage-button lanstage-button--secondary lanstage-notify-save">Save'
        "</button>"
        "</form>"
    )


def _head_switch(title: str, enabled: bool) -> str:
    """The switch in a kind's title line (sheet 01, marker 4): named by its kind for a screen
    reader, with On or Off beside it, which notify.css picks from the switch itself, so it
    follows a change before Save without a script."""
    fid = f"lanstage-kind-{next(_SWITCHES)}"
    checked = " checked" if enabled else ""
    return (
        '<div class="lanstage-notify-state">'
        f'<label for="{fid}"><span class="lanstage-sr-only">{esc(title)}</span>'
        '<span class="lanstage-notify-state__on" aria-hidden="true">On</span>'
        '<span class="lanstage-notify-state__off" aria-hidden="true">Off</span></label>'
        f'<input class=lanstage-switch type=checkbox role=switch id="{fid}" name=enabled'
        f' value="on"{checked}>{info_tip(SWITCH_TIP)}</div>'
    )


def _example(reg: dict[str, Any], zone: str, today: date) -> str:
    """What a phone shows, as one row (sheet 01, marker 3): the mark, its words, "now"."""
    title, body = example_for(reg, zone, today)
    if not title and not body:
        return ""
    return (
        '<figure class="lanstage-notify-example"><div class="lanstage-notify-example__phone">'
        f'<span class="lanstage-notify-example__mark">{icon("bell")}</span>'
        f'<div class="lanstage-notify-example__words"><p class="lanstage-notify-example__title">'
        f"{esc(title)}</p><p>{esc(body)}</p></div>"
        '<span class="lanstage-notify-muted">now</span></div>'
        "<figcaption class=lanstage-notify-muted>Example of what a phone shows</figcaption>"
        "</figure>"
    )


def _kind(found: dict[str, Any], zone: str, today: date, writable: bool) -> str:
    reg, enabled = found["topic_type"], found["config"]["enabled"]
    _, source = origin(found)
    about = f"<p>{esc(reg['description'])}</p>" if reg.get("description") else ""
    if writable:
        control = _switch_form(found, enabled=enabled)
    else:
        # A reader without the write right sees the state in words where the switch would be.
        control = (
            status_chip("ok", "On", "People can choose it in their hub.")
            if enabled
            else status_chip("plain", "Off", "Nobody at this event gets it.")
        )
    return (
        f'<section class="lanstage-card lanstage-notify-kind" id="{esc(reg["key"])}">'
        f'<div class="lanstage-notify-kind__head"><h3 class="lanstage-card__title">'
        f"{esc(reg['title'])}</h3>"
        f'<span class="lanstage-notify-kind__from">{esc(source)}</span>{control}</div>'
        f"{about}{_example(reg, zone, today)}</section>"
    )


def _switched(found: dict[str, Any] | None) -> str:
    """The notice after a switch, with Undo (sheet 01, marker 5)."""
    if found is None:
        return ""
    title, enabled = found["topic_type"]["title"], found["config"]["enabled"]
    words = (
        f"Saved. {title} is now on: people can choose it in their hub."
        if enabled
        else f"Saved. {title} is now off for everyone."
    )
    undo = _switch_form(found, enabled=not enabled, undo=True)
    return ui_notice("ok", words, actions=undo)


async def topics_page(request: Request) -> Response:
    session = await page_session(request)
    d = deps(request)
    ready = await settings_ready(d.settings)
    async with d.db.tenant() as conn:
        every = await configured(conn, d.settings if ready else None)
    ctx = tenant_of(request)
    archived = ctx["status"] == "archived"
    writable = session.has(TOPICS_WRITE) and not archived
    zone = ctx.get("time_zone") or "UTC"
    today = d.now().astimezone(ZoneInfo(zone)).date()
    top = "".join(notice(text) for name, text in NOTICES.items() if request.query_params.get(name))
    if writable:
        top += _switched(every.get(request.query_params.get("switched") or ""))
        tested = tested_words(request.query_params.get("tested") or "")
        if tested is not None:
            top += ui_notice(*tested)
        top += await box_for(request, CREW_TEST)
    if archived:
        top += notice("The event is archived: its kinds can be read, not changed.")
    elif not ready:
        top += notice("Admin is unreachable: the kinds show their defaults.", "error")
    kinds = "".join(_kind(f, zone, today, writable) for f in every.values())
    if not kinds:
        kinds = (
            '<div class="lanstage-card">'
            + empty_state(
                "bell",
                "No kinds of notification yet",
                "They appear here when a part that sends notifications is switched on.",
            )
            + "</div>"
        )
    lead = (
        '<div class="lanstage-notify-kinds__head"><h2 class="lanstage-notify-group" '
        'id="kinds-title">'
        f"Kinds of notification</h2>{info_tip(SWITCH_TIP)}</div>"
        "<p class=lanstage-notify-muted>Switch off a kind and nobody at this event gets it."
        " People's own choices are kept.</p>"
    )
    advanced = (
        f'<a class="lanstage-button lanstage-button--secondary" href="{TOPICS}/advanced">Advanced'
        "</a>"
    )
    new = (
        f'<a class="lanstage-button lanstage-button--primary" href="{TOPICS}/new">'
        f"{icon('plus')}New kind</a>"
        if writable
        else ""
    )
    body = f'{top}<section aria-labelledby="kinds-title">{lead}{kinds}</section>'
    return page(
        request,
        "Notifications",
        body,
        actions=new + advanced,
        description=DESCRIPTION,
        script=writable,
        narrow=False,
    )


def _param_value(p: dict[str, Any], raw: Any) -> Any:
    if p["type"] == "boolean":
        return raw is not None
    if p["type"] == "integer":
        try:
            return int(str(raw))
        except ValueError:
            raise bad(f"params.{p['key']}: a whole number") from None
    return str(raw or "")


async def save_config(request: Request) -> Response:
    session = await writer_session(request)
    ctx = tenant_of(request)
    key = request.path_params["topic"]
    form = await request.form()
    d = deps(request)
    await d.settings.ensure()
    async with d.db.tenant() as conn:
        every = await configured(conn, d.settings)
    found = every.get(key)
    if found is None:
        raise not_found()
    config = found["config"]
    try:
        version = int(str(form.get("config_version")))
    except ValueError:
        raise bad("config_version: required") from None
    if version != config["config_version"]:
        raise VersionConflict(f"config_version is {config['config_version']}")
    try:
        shown = json.loads(str(form.get("shown")))
    except ValueError:
        raise bad("shown: the values the form showed") from None
    if shown != json.loads(shown_values(config)):
        raise VersionConflict("changed meanwhile, here or in admin's settings; reload")
    back = "/advanced" if form.get("back") == "advanced" else ""
    # Only what the person changed on the form: a value they left alone is never written back.
    body: dict[str, Any] = {"config_version": version}
    enabled = form.get("enabled") is not None
    if enabled != shown["enabled"]:
        body["enabled"] = enabled
    if form.get("only") == "enabled":
        if len(body) == 1:
            return redirect(f"?unchanged={key}#{key}")
        await write_config(d, ctx["tenant_id"], session.user_id, key, body)
        return redirect(f"?switched={key}#{key}")
    channels = [c for c in shown_channels(found, every) if form.get(f"channel_{c}") is not None]
    if channels != shown["channels"]:
        body["channels"] = channels
    params = {
        p["key"]: value
        for p in found["topic_type"].get("params") or []
        if (value := _param_value(p, form.get(f"param_{p['key']}")))
        != shown["params"].get(p["key"])
    }
    if params:
        body["params"] = params
    if len(body) == 1:
        return redirect(f"{back}?unchanged={key}#{key}")
    await write_config(d, ctx["tenant_id"], session.user_id, key, body)
    return redirect(f"{back}?saved={key}#{key}")


ROUTES = [
    Route("/admin/topics", topics_page, methods=["GET"]),
    Route("/admin/topics/{topic}", save_config, methods=["POST"]),
]
