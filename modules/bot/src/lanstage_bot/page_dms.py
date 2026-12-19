"""The Overview's dev DM allowlist (#1038; dev_dms.py): shown only on a dev host, where it decides
who gets DMs at all. Each change sends the whole list to the contract's PUT, so a Remove carries
the others and Add carries everyone listed plus the new id. Every form also sends one empty id,
which the API drops: an emptied list still names its field."""

from __future__ import annotations

from lanstage_kit import ui
from lanstage_kit.ui import esc

from .deps import Deps
from .dev_dms import listed
from .page_web import BASE, View, button, form

API = "/api/bot/dms/dev-allowlist"
HEAD = "Direct messages on this dev host"
LEAD = (
    "This host runs a dev build, so the bot sends DMs only to the Discord accounts listed here. "
    "Every other DM is dropped and logged."
)
DONE = f"{BASE}/?done=dms_listed"


def _ids(ids: list[str]) -> str:
    fields = ['<input type="hidden" name="discord_user_ids" data-bot-list value="">']
    fields += [
        f'<input type="hidden" name="discord_user_ids" data-bot-list value="{esc(i)}">' for i in ids
    ]
    return "".join(fields)


def _row(view: View, ids: list[str], one: str) -> str:
    remove = ""
    if view.writes:
        others = [i for i in ids if i != one]
        remove = form(API, "PUT", DONE, _ids(others) + button("Remove", "ghost"))
    return f'<li class="bot-dms__row"><code>{esc(one)}</code>{remove}</li>'


def _add(ids: list[str]) -> str:
    field = (
        '<label class="lanstage-field"><span class="lanstage-field__label">Discord user id</span>'
        '<input class="lanstage-input" name="discord_user_ids" data-bot-list inputmode="numeric"'
        ' pattern="\\s*[0-9]{17,20}\\s*" required autocomplete="off"></label>'
    )
    hint = (
        '<p class="lanstage-field__hint">In Discord, with Developer Mode on: right-click the'
        " person, then Copy User ID.</p>"
    )
    row = f'<div class="bot-dms__add">{field}{button("Add")}</div>'
    return form(API, "PUT", DONE, _ids(ids) + row + hint)


async def section(d: Deps, view: View) -> str:
    if not d.dev:
        return ""
    ids = await listed(d)
    if ids is None:
        body = ui.notice(
            "down",
            "The list could not be read",
            "Admin did not answer. Until it does, nobody gets a DM. Try again in a moment.",
        )
    else:
        rows = "".join(_row(view, ids, one) for one in ids)
        body = (
            f'<ul class="bot-dms__list">{rows}</ul>'
            if ids
            else '<p class="lanstage-muted">Nobody is listed, so nobody gets a DM.</p>'
        )
        if view.writes:
            body += _add(ids)
    return (
        f'<section class="bot-dms"><h2 class="bot-h2">{HEAD}</h2>'
        f'<p class="lanstage-muted">{esc(LEAD)}</p>{body}</section>'
    )
