"""The Event page's Venue section (#782 part B, plan D7): the venue's name and network addresses
read only (the platform admin's), and the event's own copy to edit: address, Wi-Fi, house rules and
the floor plan, through the tenants API's venue info (contracts/tenants.md, Venue profile)."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from lanstage_kit.rights import Session
from lanstage_kit.ui import esc, notice

from .access_pages import READ_ONLY
from .event_widgets import (
    NOT_SET,
    EventData,
    Retry,
    card,
    save_form,
    status,
    text_area,
    text_input,
    typed,
    words,
)
from .pages import BASE

EVENT = f"{BASE}/event"
PLAN = "/api/tenants/current/venue-info/floor-plan"
VISIBILITY = (
    ("public", "Everyone who opens the info page"),
    ("attendees", "Members only, so guests never see the password"),
)
MAX_WIFI = 10


def wifi_rows(form: Mapping[str, str]) -> list[dict[str, Any]]:
    """The networks a submitted form keeps, in order: a row without a name or marked to remove is
    left out, an empty password or note is none."""
    networks = []
    for i in range(MAX_WIFI + 1):
        ssid = form.get(f"wifi_{i}_ssid", "").strip()
        if not ssid or form.get(f"wifi_{i}_remove"):
            continue
        networks.append(
            {
                "ssid": ssid,
                "password": form.get(f"wifi_{i}_password") or None,
                "note": form.get(f"wifi_{i}_note") or None,
                "visibility": form.get(f"wifi_{i}_visibility", "attendees"),
            }
        )
    return networks


def _wifi_row(i: int, net: Mapping[str, Any], *, new: bool) -> str:
    def val(key: str) -> str:
        return esc(net.get(key) or "")

    options = "".join(
        f'<option value="{v}"{" selected" if v == net.get("visibility", "attendees") else ""}>'
        f"{esc(words)}</option>"
        for v, words in VISIBILITY
    )
    remove = (
        ""
        if new
        else f'<label class="lanstage-small"><input type=checkbox name="wifi_{i}_remove" value="1">'
        " Remove this network</label>"
    )
    title = "Add a network" if new else f"Network {i + 1}"
    return (
        '<fieldset class="lanstage-form lanstage-fieldset">'
        f'<legend class="lanstage-field__label">{title}</legend>'
        f'<label class="lanstage-small" for="ev-wifi-{i}-ssid">Name (SSID)</label>'
        f'<input class="lanstage-input" id="ev-wifi-{i}-ssid" name="wifi_{i}_ssid" '
        f'value="{val("ssid")}" maxlength=32>'
        f'<label class="lanstage-small" for="ev-wifi-{i}-password">Password</label>'
        f'<input class="lanstage-input" id="ev-wifi-{i}-password" name="wifi_{i}_password" '
        f'value="{val("password")}" maxlength=64 autocomplete="off">'
        f'<label class="lanstage-small" for="ev-wifi-{i}-visibility">Who sees it</label>'
        f'<select class="lanstage-input" id="ev-wifi-{i}-visibility" name="wifi_{i}_visibility">'
        f"{options}</select>"
        f'<label class="lanstage-small" for="ev-wifi-{i}-note">Note</label>'
        f'<input class="lanstage-input" id="ev-wifi-{i}-note" name="wifi_{i}_note" '
        f'value="{val("note")}" maxlength=500>{remove}</fieldset>'
    )


def _venue_ref(venue: Mapping[str, Any] | None, code: int = 404) -> str:
    if venue is None:
        if code == 403:
            # Which venue is the event admins' to see; the viewer's rows below need no line.
            return ""
        if code != 404:
            return "<p>The venue didn't answer.</p>"
        return "<p>No venue: an online event, or the platform admin has not chosen one yet.</p>"
    addresses = ", ".join(str(a) for a in venue.get("addresses", [])) or NOT_SET
    return (
        f"<p><strong>{esc(venue.get('name'))}</strong>. The platform admin keeps the venue. Its "
        f"network addresses, used only by the venue-only options: <code>{esc(addresses)}</code>."
        "</p>"
    )


def _read_only(data: EventData, info: Mapping[str, Any], nets: Sequence[Mapping[str, Any]]) -> str:
    """The venue as label and value rows, like Basics, for a viewer who may not change it."""
    rows: list[tuple[str, Any]] = []
    if data.venue is not None:
        rows.append(("Venue", data.venue.get("name") or NOT_SET))
    rows += [
        ("Address", info.get("address") or NOT_SET),
        ("Wi-Fi", ", ".join(str(w.get("ssid")) for w in nets) or NOT_SET),
        ("House rules", info.get("house_rules") or NOT_SET),
        ("Floor plan", "Set" if info.get("floor_plan") is not None else NOT_SET),
    ]
    link = (
        f'<p><a href="{PLAN}" target="_blank" rel="noopener">Open the floor plan</a></p>'
        if info.get("floor_plan") is not None
        else ""
    )
    return words(rows) + link + f"<p>{esc(READ_ONLY)}</p>"


def _plan(info: Mapping[str, Any], can: bool) -> str:
    has = info.get("floor_plan") is not None
    now = (
        f'<p>A floor plan is set. <a href="{PLAN}" target="_blank" rel="noopener">Open it</a>.</p>'
        if has
        else "<p>No floor plan yet.</p>"
    )
    if not can:
        return now
    upload = (
        '<div class="lanstage-field"><label class="lanstage-field__label" for="ev-floor-plan">'
        'Floor plan</label><input class="lanstage-input" id="ev-floor-plan" type="file" '
        'name="floor_plan" accept="image/png,image/jpeg,image/webp" required>'
        '<p class="lanstage-field__hint">PNG, JPEG or WebP, at most 10 MB.</p></div>'
    )
    form = save_form(f"{EVENT}/floor-plan", "kind", "floor_plan", upload).replace(
        'class="lanstage-form"', 'class="lanstage-form" enctype="multipart/form-data"', 1
    )
    return now + form


def venue_section(session: Session, data: EventData, retry: Retry | None) -> str:
    info = data.venue_info
    ref = _venue_ref(data.venue, data.venue_status)
    if info is None:
        body = ref + notice("warn", "The venue info didn't answer.")
        return card("venue", "Venue", status(data, "venue", retry) + body)
    can = session.has("tenants.venue_info.write")
    form = typed("venue", retry)
    nets: Sequence[Mapping[str, Any]] = (
        wifi_rows(form) if form else [dict(w) for w in info.get("wifi", [])]
    )
    if not can:
        # The venue's name is one of the rows; a line stays only where it says what is missing.
        lead = "" if data.venue is not None else ref
        return card(
            "venue", "Venue", status(data, "venue", retry) + lead + _read_only(data, info, nets)
        )
    head = status(data, "venue", retry) + ref
    rows = "".join(_wifi_row(i, n, new=False) for i, n in enumerate(nets))
    if len(nets) < MAX_WIFI:
        rows += _wifi_row(len(nets), {}, new=True)
    fields = (
        text_input(
            "address",
            "Address",
            str(form.get("address", info.get("address") or "")),
            hint="The street address people come to.",
        )
        + f'<div class="lanstage-field"><p class="lanstage-field__label">Wi-Fi</p>{rows}</div>'
        + text_area(
            "house_rules",
            "House rules",
            str(form.get("house_rules", info.get("house_rules") or "")),
            maxlength=20000,
            hint="Shown on the event's info page.",
        )
    )
    body = head + save_form(f"{EVENT}/venue", "revision", info.get("revision", 0), fields)
    return card("venue", "Venue", body + _plan(info, True))
