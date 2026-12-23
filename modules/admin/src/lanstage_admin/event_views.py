"""The Event page's sections (#782 part B, plan D7, D8, D10, D11; the admin control room pack, sheet
07): one card per owner, each its own form and Save, so a refusal or a conflict names one section
and nothing saves half. Without the owner's right a section says its values in words."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from lanstage_kit.rights import Session
from lanstage_kit.ui import day_label, esc, local_time, notice, status_chip

from .access_pages import ACCESS, ACCESS_SETTINGS, DEFAULTS, MISSING, READ_ONLY
from .event_language import language_section, look_section
from .event_storage import storage_section
from .event_venue import venue_section
from .event_widgets import (
    NOT_SET,
    EventData,
    Retry,
    card,
    choice,
    local_input,
    text_area,
    text_input,
    words,
)
from .event_widgets import status as _status
from .event_widgets import typed as _typed
from .module_switch import modules_section
from .pages import BASE
from .zones import zone_groups, zone_label

EVENT = f"{BASE}/event"


def _zones(current: str) -> str:
    names = [current, *(z for _, zones in zone_groups() for z, _ in zones if z != current)]
    return "".join(f'<option value="{esc(z)}">' for z in names)


def basics(session: Session, data: EventData, retry: Retry | None) -> str:
    tenant = data.tenant
    head = _status(data, "basics", retry)
    if tenant is None:
        return card("basics", "Basics", notice("warn", "The event's details didn't answer."))
    zone = str(tenant.get("time_zone") or "UTC")
    typed = _typed("basics", retry)
    if not (session.has("tenants.event.write") and "revision" in tenant):
        rows = [
            ("Name", tenant.get("name")),
            ("Short name", tenant.get("short_name") or NOT_SET),
            ("Starts", _when(tenant.get("starts_at"), zone)),
            ("Ends", _when(tenant.get("ends_at"), zone)),
            ("Time zone", zone_label(zone)),
            ("Poster text", tenant.get("description") or NOT_SET),
        ]
        return card("basics", "Basics", head + words(rows))

    def value(key: str, now: Any) -> str:
        return str(typed.get(key, "" if now is None else now))

    fields = (
        text_input("name", "Name", value("name", tenant.get("name")), maxlength=120)
        + text_input(
            "short_name",
            "Short name",
            value("short_name", tenant.get("short_name")),
            maxlength=24,
            hint="For narrow screens, such as a phone's header. Leave empty to use the name.",
        )
        + local_input(
            "starts_at", "Starts", value("starts_at", _local(tenant.get("starts_at"), zone))
        )
        + local_input("ends_at", "Ends", value("ends_at", _local(tenant.get("ends_at"), zone)))
        + text_input(
            "time_zone",
            "Time zone",
            value("time_zone", zone),
            hint="Type to search, for example Helsinki. Every time of the event is in this zone.",
            extra=' list="event-zones" autocomplete="off"',
        )
        + f'<datalist id="event-zones">{_zones(zone)}</datalist>'
        + text_area(
            "description",
            "Poster text",
            value("description", tenant.get("description")),
            maxlength=500,
            hint="A sentence or two for the event's front page.",
        )
    )
    return card(
        "basics",
        "Basics",
        head,
        form=(f"{EVENT}/basics", tenant["revision"], fields),
    )


def _local(iso: Any, zone: str) -> str:
    return local_time(str(iso), zone).strftime("%Y-%m-%dT%H:%M") if iso else ""


def _when(iso: Any, zone: str) -> str:
    if not iso:
        return NOT_SET
    return f"{day_label(str(iso), zone)} {_local(iso, zone)[11:]}"


def _hostname_row(hostname: Any, primary: bool) -> str:
    chip = (
        " " + status_chip("ok", "Primary", "Links, QR codes and screens use this address.")
        if primary
        else ""
    )
    return f"<li><code>{esc(hostname)}</code>{chip}</li>"


def web(data: EventData) -> str:
    hostnames = data.hostnames
    note = (
        # Below the list, not a card__desc: its pull-up margin laid it over the last address.
        '<p class="lanstage-muted lanstage-small">The platform admin adds and changes these.</p>'
    )
    if hostnames is None and data.hostnames_status == 403:
        # The full list is the event admins'; the primary address is the event's own, which the
        # viewer already has, so show it rather than a line about who may see more.
        primary = data.ctx["primary_hostname"] if data.ctx else None
        hostnames = [{"hostname": primary, "primary": True}] if primary else []
    if hostnames is None:
        return card("web", "Web addresses", notice("warn", "The web addresses didn't answer."))
    if not hostnames:
        return card("web", "Web addresses", f"<p>No web addresses yet.</p>{note}")
    rows = "".join(_hostname_row(h.get("hostname"), bool(h.get("primary"))) for h in hostnames)
    return card("web", "Web addresses", f'<ul class="lanstage-plain-list">{rows}</ul>{note}')


def access(session: Session, data: EventData, retry: Retry | None) -> str:
    tenant = data.tenant or {}
    source: Mapping[str, Any] = tenant if "admin_access" in tenant else (data.ctx or {})
    typed = _typed("access", retry)
    values = {
        key: str(typed.get(key, source.get(key, MISSING[key]))) for key, *_ in ACCESS_SETTINGS
    }
    head = _status(data, "access", retry)
    read_only = retry is not None and retry.section == "access" and retry.read_only
    if read_only or not (session.has("tenants.access.write") and "revision" in tenant):
        rows = [
            (title, dict((v, w) for v, w, _ in opts).get(values[key], values[key]))
            for key, title, opts in ACCESS_SETTINGS
        ]
        return card(
            "access",
            "Access",
            head + words(rows) + f"<p>{esc(READ_ONLY)}</p>",
        )
    fields = "".join(
        choice(key, title, opts, values[key], DEFAULTS[key]) for key, title, opts in ACCESS_SETTINGS
    )
    return card("access", "Access", head, form=(ACCESS, tenant["revision"], fields))


def modules(session: Session, data: EventData, retry: Retry | None) -> str:
    return modules_section(session, data, retry, f"{EVENT}/modules")


def organisers(session: Session, data: EventData, retry: Retry | None) -> str:
    tenant = data.tenant or {}
    head = _status(data, "organisers", retry)
    people = f'<p>Roles are given on <a href="{BASE}/people">People</a>.</p>'
    contact = str(
        _typed("organisers", retry).get("contact_user_id", tenant.get("contact_user_id") or "")
    )
    names = dict(data.people)
    if not (session.has("tenants.event.write") and "revision" in tenant):
        shown = names.get(contact, "Nobody yet") if contact else "Nobody yet"
        return card("organisers", "Organisers", head + people + words([("Contact person", shown)]))
    options = '<option value="">Nobody yet</option>' + "".join(
        f'<option value="{esc(uid)}"{" selected" if uid == contact else ""}>{esc(name)}</option>'
        for uid, name in data.people
    )
    field_ = (
        f'{people}<div class="lanstage-field"><label class="lanstage-field__label" '
        'for="ev-contact">'
        "Contact person</label>"
        f'<select class="lanstage-input" id="ev-contact" name="contact_user_id">'
        f'{options}</select><p class="lanstage-field__hint">Who people ask about the event. '
        "Organisers see the name; guests never do.</p></div>"
    )
    return card(
        "organisers", "Organisers", head, form=(f"{EVENT}/contact", tenant["revision"], field_)
    )


def privacy(data: EventData) -> str:
    """Retention only: the files' space is the Storage section's (#949)."""
    tenant = data.tenant or {}
    zone = str(tenant.get("time_zone") or "UTC")
    text = (
        "Presence data is deleted 30 days after the event is archived; other personal data is "
        "made anonymous 12 months after."
    )
    if tenant.get("presence_delete_at"):
        text += f" Presence data goes on {day_label(str(tenant['presence_delete_at']), zone)}."
    return card("privacy", "Privacy", f"<p>{esc(text)}</p>")


def series(data: EventData) -> str:
    own = (data.tenant or {}).get("series_id")
    if data.series and data.series.get("name"):
        body = f"<p>Part of the series {esc(data.series['name'])}.</p>"
    elif own:
        # Until the series route answers (#150), the tenant's own reference names it.
        body = f"<p>Part of the series <code>{esc(own)}</code>. The platform admin keeps it.</p>"
    else:
        body = "<p>Not part of a series. The platform admin adds events to a series.</p>"
    return card("series", "Series", body)


def event_view(session: Session, data: EventData, retry: Retry | None = None) -> str:
    """Sheet 07's order (#1522): what an organiser looks at first in two columns on a PC (A),
    the rest below, one column on a phone (B). Each column is its own block, so the page reads,
    tabs and stacks down the left column before the right one."""
    left = (
        basics(session, data, retry),
        language_section(session, data, retry),
        venue_section(session, data, retry),
    )
    right = (look_section(data), access(session, data, retry))
    rest = (
        web(data),
        modules(session, data, retry),
        organisers(session, data, retry),
        storage_section(session, data, retry),
        privacy(data),
        series(data),
    )
    return (
        '<div class="lanstage-event__columns">'
        f'<div class="lanstage-event__column">{"".join(left)}</div>'
        f'<div class="lanstage-event__column">{"".join(right)}</div></div>'
        f'<div class="lanstage-event__rest">{"".join(rest)}</div>'
    )
