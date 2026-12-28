"""The full item form: add an item, or edit and move one. A move shows its preview first. An
edit tells people unless the organiser unticks "Tell people" for a quiet fix (#388)."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from lanstage_kit import KitError
from starlette.datastructures import FormData
from starlette.requests import Request
from starlette.responses import Response
from starlette.routing import Route

from . import forms, history, items, merge, model, store, templates, undo
from .deps import Deps, deps
from .effective import read_channels
from .event_dates import event_days
from .inverse import Inverse
from .kinds import int_query, not_found
from .preview import change_of, moved_line, preview_html, told
from .times import api_time, from_local, iso_day, local_input, next_minute, posted_when, zone_of
from .web import (
    BASE,
    button,
    check,
    esc,
    field,
    hidden,
    notice,
    page,
    page_writer,
    redirect,
    text_input,
    when_inputs,
)

ITEM_ABOUT = (
    "An item of the run of show: what happens, when, where and for whom, and who is reminded of it."
)
MOVE_ABOUT = "Check what moves and who is told before the new time is saved."


def _days(request: Request) -> list[date]:
    return event_days(request, deps(request).now().astimezone(zone_of(request)).date())


async def _form(
    request: Request, values: dict[str, Any], kinds: Any, action: str, error: str = ""
) -> str:
    revision = values.get("revision")
    days = _days(request)
    starts = values.get("starts") or ""
    starts_day = iso_day(starts[:10])
    return (
        (notice(error, "error") if error else "")
        + f'<form method=post action="{action}" class="lanstage-agenda-form '
        'lanstage-agenda-choice">'
        + (hidden({"revision": revision}) if revision else "")
        + field(
            "Title",
            text_input("title", values.get("title") or "", required=True, maxlength=120),
        )
        + forms.kind_select(kinds, values.get("kind"))
        + field("Starts", when_inputs("starts", "Starts", starts, days, required=True))
        + field(
            "Ends",
            when_inputs("ends", "Ends", values.get("ends"), days, fallback=starts_day),
            "Empty for a moment in time, like doors opening.",
        )
        + forms.visibility_select(values.get("visibility"))
        + forms.defaults_fields(values, await deps(request).zones())
        + field(
            "About",
            f'<textarea class="lanstage-input" name=description maxlength=2000>'
            f"{esc(values.get('description') or '')}</textarea>",
        )
        + (_announce_check(values) if revision else "")
        + f'<div class="lanstage-agenda-actions">{_save(bool(revision))}</div></form>'
    )


def _save(editing: bool) -> str:
    """An edit's button says what it does (sheet 5, "Edit has the same choice"); confirm.css shows
    the one that matches the "Tell people" box."""
    if not editing:
        return button("Save")
    told = button("Save and tell everyone", **{"data-announce": "1"})
    return told + button("Save quietly", **{"data-announce": "0"})


def _announce_check(values: dict[str, Any]) -> str:
    """Only an edit has the choice: an added item has nothing to announce yet. Ticked unless the
    form comes back after a refusal with it unticked."""
    return check(
        "announce",
        "Tell people (Discord, phones)",
        values.get("announce", "1") == "1",
        "Untick for a quiet fix, such as a typo: nothing is announced, and a reminder that has"
        " gone out does not go out again. Screens and the hub still show the change.",
    )


def _posted(form: FormData) -> dict[str, Any]:
    """The form as posted, for showing it again after a refusal."""
    values: dict[str, Any] = {k: form.get(k) for k in form}
    values["starts"], values["ends"] = posted_when(form, "starts"), posted_when(form, "ends")
    try:
        values["reminder_leads_minutes"] = forms.leads_from(str(form.get("reminders") or ""))
    except KitError:
        values["reminder_leads_minutes"] = None
    values["notify"] = forms.notify_from(form)
    values["announce"] = form.get("announce") or ""
    return values


def _fields(form: FormData, tz: ZoneInfo) -> dict[str, Any]:
    """The posted form as the API's fields."""
    ends = posted_when(form, "ends").strip() or None
    return {
        "title": forms.opt_text(form, "title"),
        "kind": form.get("kind"),
        "starts_at": from_local(posted_when(form, "starts"), tz, "starts"),
        "ends_at": None if ends is None else from_local(ends, tz, "ends"),
        "visibility": form.get("visibility"),
        "description": forms.opt_text(form, "description"),
        **forms.defaults_from(form),
    }


async def _kinds(d: Deps) -> Any:
    async with d.db.tenant() as conn:
        await store.ensure_event(conn)
        return await store.kinds(conn)


async def new_page(request: Request) -> Response:
    await page_writer(request)
    d = deps(request)
    tz, now = zone_of(request), d.now()
    try:
        day = date.fromisoformat(request.query_params.get("day", ""))
    except ValueError:
        day = now.astimezone(tz).date()
    starts = next_minute(now)
    if day != now.astimezone(tz).date():
        starts = datetime.combine(day, time(12, 0), tz)
    values: dict[str, Any] = {"starts": local_input(api_time(starts), tz), "visibility": "public"}
    async with d.db.tenant() as conn:
        rows = await templates.all_templates(conn)  # makes the event's starter kinds too
        kinds = await store.kinds(conn)
        chosen = request.query_params.get("template")
        template = next((r for r in rows if r["id"] == chosen), None)
    if template is not None:
        values.update({k: template[k] for k in templates.FIELDS if k != "name"})
        if template["minutes"]:
            values["ends"] = local_input(
                api_time(starts + timedelta(minutes=template["minutes"])), tz
            )
    links = " · ".join(
        f'<a href="{BASE}/items/new?day={day}&amp;template={esc(r["id"])}">{esc(r["name"])}</a>'
        for r in rows
    )
    body = (f"<p>Start from a template: {links}</p>" if links else "") + await _form(
        request, values, kinds, f"{BASE}/items/new"
    )
    return page(request, "New item", body, description=ITEM_ABOUT)


async def add_page(request: Request) -> Response:
    session = await page_writer(request)
    d = deps(request)
    tz = zone_of(request)
    form = await request.form()
    inverse = Inverse()
    try:
        item = await items.add(d, session, _fields(form, tz), inverse=inverse)
    except KitError as exc:
        body = await _form(
            request, _posted(form), await _kinds(d), f"{BASE}/items/new", exc.message
        )
        return page(request, "New item", body, status=400, description=ITEM_ABOUT)
    path = f"/?day={_day(item['starts_at'], tz)}&done=added"
    return redirect(undo.with_undo(path, await undo.save(d, session, inverse)), item, d.now())


def _day(value: str, tz: ZoneInfo) -> str:
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(tz).date().isoformat()


async def load_item(d: Deps, item_id: str) -> tuple[Any, dict[str, Any], Any]:
    channels = await read_channels(d)
    async with d.db.tenant() as conn:
        row = await store.item(conn, item_id)
        if row is None:
            raise not_found("item")
        kinds = await store.kinds(conn)
    return row, model.item_json(row, kinds, channels), kinds


def _values_of(item: dict[str, Any], tz: ZoneInfo) -> dict[str, Any]:
    return {
        **item,
        "starts": local_input(item["starts_at"], tz),
        "ends": local_input(item.get("ends_at"), tz),
    }


async def edit_page(request: Request) -> Response:
    await page_writer(request)
    d = deps(request)
    tz = zone_of(request)
    row, item, kinds = await load_item(d, request.path_params["item_id"])
    action = f"{BASE}/items/{esc(row['id'])}/edit"
    return page(
        request,
        f"Edit {row['title']}",
        await _form(request, _values_of(item, tz), kinds, action),
        description=ITEM_ABOUT,
    )


async def save_page(request: Request) -> Response:
    session = await page_writer(request)
    d = deps(request)
    tz = zone_of(request)
    row, item, kinds = await load_item(d, request.path_params["item_id"])
    form = await request.form()
    action = f"{BASE}/items/{esc(row['id'])}/edit"
    current = _values_of(item, tz)
    try:
        fields = _fields(form, tz)
        sent = model.revision(int_query(str(form.get("revision") or "")))
        if sent != row["revision"]:
            rebased = await merge.rebase(d, row, sent, fields, tz)
            if not rebased.complete or rebased.clash:
                return await _clash_page(request, form, rebased, item, kinds, tz)
            fields = rebased.fields
        fields["announce"] = form.get("announce") == "1"
        # Only times the organiser changed are sent: sending the current time of a delayed item
        # would be a move that clears its delay.
        for key, name in (("starts_at", "starts"), ("ends_at", "ends")):
            if key in fields and posted_when(form, name) == current[name]:
                del fields[key]
        fields["revision"] = row["revision"]
        moving = "starts_at" in fields or "ends_at" in fields
        if moving and not form.get("confirm"):
            return _move_preview(request, form, row, kinds, fields, tz)
        inverse = Inverse()
        edited = await items.edit(d, session, row["id"], fields, inverse=inverse)
    except KitError as exc:
        if exc.code == "version_conflict":
            raise
        body = await _form(request, _posted(form), kinds, action, exc.message)
        return page(request, f"Edit {row['title']}", body, status=400, description=ITEM_ABOUT)
    path = f"/?day={_day(fields.get('starts_at') or item['starts_at'], tz)}&done=saved"
    return redirect(undo.with_undo(path, await undo.save(d, session, inverse)), edited, d.now())


async def _clash_page(
    request: Request,
    form: FormData,
    rebased: merge.Rebased,
    item: dict[str, Any],
    kinds: Any,
    tz: ZoneInfo,
) -> Response:
    """Who changed what since the form was read, and the form again as the item is now."""
    if not rebased.complete:
        raise model.conflict("version_conflict", "the item changed: read it again")
    values = _values_of(item, tz)
    # The organiser's "Tell people" choice stays: re-entering a quiet fix must not announce it.
    values["announce"] = form.get("announce") or ""
    changes = "".join(f"<li>{esc(history.line(r, tz))}</li>" for r in rebased.log)
    body = (
        notice(
            f"Someone changed this item meanwhile. Your change to {history.labels(rebased.clash)}"
            " was not saved: the form shows the item as it is now.",
            "error",
        )
        + f'<ul class="lanstage-agenda-changes">{changes}</ul>'
        + await _form(request, values, kinds, f"{BASE}/items/{esc(item['id'])}/edit")
    )
    return page(request, f"Edit {item['title']}", body, status=409, description=ITEM_ABOUT)


def _move_preview(
    request: Request, form: FormData, row: Any, kinds: Any, fields: dict[str, Any], tz: ZoneInfo
) -> Response:
    starts = model.parse_time(fields.get("starts_at", item_time(row["starts_at"])), "starts_at")
    ends_raw = fields["ends_at"] if "ends_at" in fields else item_time(row["ends_at"])
    ends = None if ends_raw is None else model.parse_time(ends_raw, "ends_at")
    if ends is not None and ends <= starts:
        raise model.invalid("the end must be after the start")
    channels = list(model.DEFAULT_CHANNELS)  # moves tell nobody, so channels do not matter
    now = deps(request).now()
    change = change_of(row, kinds, channels, starts)
    preview = preview_html(
        [moved_line(row, starts, ends, tz) + " (a new plan: no delay shows)"],
        [],
        told("move", [change], now, announce=fields["announce"]),
    )
    keep = {k: form.getlist(k) for k in form}
    body = (
        preview
        + f'<form method=post action="{BASE}/items/{esc(row["id"])}/edit"'
        + ' class="lanstage-agenda-actions">'
        + hidden({**keep, "confirm": "1"})
        + button("Move it" if fields["announce"] else "Move it quietly")
        + '<a class="lanstage-button lanstage-button--secondary" '
        f'href="{BASE}/items/{esc(row["id"])}">'
        "Back</a></form>"
    )
    return page(request, f"Move {row['title']}", body, description=MOVE_ABOUT)


def item_time(value: datetime | None) -> str | None:
    return None if value is None else model.iso(value)


ROUTES = [
    Route("/items/new", new_page, methods=["GET"]),
    Route("/items/new", add_page, methods=["POST"]),
    Route("/items/{item_id}/edit", edit_page, methods=["GET"]),
    Route("/items/{item_id}/edit", save_page, methods=["POST"]),
]
