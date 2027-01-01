"""The Channels and Check tabs (mockups 03 and 04 of the step 6 brief), drawn from the contract's
own reads (contracts/bot.md, Purposes and The setup check): each purpose bound to a channel or a
role of the server, missing, or not on; and per feature what the bot needs there, whether it has
it, and the whole sentence that fixes it."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from lanstage_kit import ui
from lanstage_kit.ui import esc

from . import server as live
from .page_overview import FEATURE_LABELS
from .page_web import BASE, View, button, form, here, link, time_words
from .perms import MANAGE_CHANNELS, MANAGE_ROLES, names
from .purposes import BY_NAME, TYPES

ABOUT = {
    "announcements": "Announcements and the run of show",
    "now_and_next": "The living board, pinned",
    "food": "Orders, edited in place",
    "photos": "A crew member's reaction on a picture here puts it on the screen",
    "crew": "Crew-only posts",
    "alerts": "Alerts for the crew, one message per incident",
    "tournaments": "Match posts, and players' clips and photos for the crew's queue",
    "match_voice": "A category for match channels",
    "finals": "The mini tourney's news, while /finals is on here",
    "finals_voice": "A category for the mini tourney teams' voice rooms, while /finals is on here",
    "crew_role": "The crew, who see the crew channel",
    "attendee_role": "Everyone at the event",
    "alert_role": "Mentioned when something is down",
}
TITLES = {
    "announcements": "Announcements",
    "now_and_next": "Now and next",
    "food": "Food",
    "photos": "Photos",
    "crew": "Crew",
    "tournaments": "Tournaments",
    "match_voice": "Match voice",
    "finals": "Finals",
    "finals_voice": "Finals voice",
    "alerts": "Alerts",
    "crew_role": "Crew",
    "attendee_role": "Attendees",
    "alert_role": "Crew on duty",
}
# What a purpose that is off was for, in the folded row's few words.
OFF_WORDS = {
    "food": "food orders",
    "photos": "pictures for the screen",
    "tournaments": "match posts",
    "match_voice": "a category",
    "finals": "the mini tourney's news",
    "finals_voice": "the mini tourney teams' voice rooms",
}
# What turns a purpose on, as the organiser knows it: its feature, not its flag.
FEATURE_OF = {
    "pizza.enabled": "Food",
    "screen.photos": "the photo wall",
    "tournament.enabled": "Tournaments",
    "finals.enabled": "Finals",
}
CHIPS = {
    "bound": ("ok", "Set", "The bot uses this one."),
    "missing": ("degraded", "Missing", "Nothing is picked, or the one picked was deleted."),
}
SECTIONS = (
    ("Channels", "Where the bot posts. Pick an existing channel, or create it."),
    ("Roles", "Who the bot treats as crew and as attendees."),
)


def _shown(kind: str, name: Any) -> str:
    return f"# {name}" if kind == "channel" else (f"@{name}" if kind == "role" else str(name))


def _options(server: live.Server, kind: str) -> list[tuple[str, str]]:
    """The pick list, read live: channels of the purpose's type, or the roles the bot may
    use (neither @everyone nor an integration's own)."""
    if kind == "role":
        roles = [
            r for r in server.roles.values() if r["id"] != server.guild_id and not r.get("managed")
        ]
        roles.sort(key=lambda r: -(r.get("position") or 0))
        return [(str(r["id"]), _shown("role", r.get("name"))) for r in roles]
    found = [c for c in server.channels.values() if c.get("type") in TYPES[kind]]
    found.sort(key=lambda c: (c.get("position") or 0, c["id"]))
    return [(str(c["id"]), _shown(kind, c.get("name"))) for c in found]


def _pick(p: dict[str, Any], server: live.Server, setup: bool) -> str:
    """A wide picker that saves as soon as one is picked (discord.js sends the change)."""
    name, current = p["purpose"], p["target_id"] if p["state"] == "bound" else None
    empty = "Pick a role…" if p["kind"] == "role" else "Pick a channel…"
    # On a bound row the placeholder would send null as soon as a key or a slip lands on it,
    # unbinding the purpose with no confirm: there it cannot be picked.
    off = " disabled" if current else ""
    options = f'<option value=""{off}>{empty}</option>' + "".join(
        f'<option value="{esc(v)}"{" selected" if v == current else ""}>{esc(label)}</option>'
        for v, label in _options(server, p["kind"])
    )
    cls = "lanstage-input bot-pick" + ("" if current else " bot-pick--empty")
    body = (
        f'<select class="{cls}" name="target_id" data-bot-null data-bot-autosubmit'
        f' aria-label="{esc(TITLES[name])}">{options}</select>'
    )
    done = f"{here('/channels', setup)}{'&' if setup else '?'}saved={name}#p-{name}"
    return form(f"/api/bot/guild/purposes/{name}", "PUT", done, body)


def _lacks(p: dict[str, Any], server: live.Server) -> str | None:
    """What the bot's role needs before it can make this purpose, as Discord names it; None when
    it can (templates.create_missing's own rule)."""
    needed = MANAGE_ROLES if p["kind"] == "role" else MANAGE_CHANNELS
    return None if server.base() & needed else names(needed)[0]


def _create(p: dict[str, Any], setup: bool) -> str:
    """The row's own Create: the bot makes this one purpose from its template."""
    name = p["purpose"]
    field = f'<input type="hidden" name="purposes" value="{esc(name)}" data-bot-list>'
    label = f"Create {_shown(p['kind'], BY_NAME[name].template_name)}"
    done = f"{here('/channels', setup)}{'&' if setup else '?'}done=made"
    return form(
        "/api/bot/guild/purposes/create-missing",
        "POST",
        done,
        field + button(label, "ghost", cls="bot-create"),
        made=True,
    )


def _row(view: View, p: dict[str, Any], server: live.Server, setup: bool, saved: str) -> str:
    name = p["purpose"]
    kind, label, words = CHIPS[p["state"]]
    info = (
        f'<div class="bot-row__info"><p class="bot-row__name">{esc(TITLES[name])}</p>'
        f'<p class="bot-row__what">{esc(ABOUT[name])}</p>'
    )
    if p["state"] == "missing" and p["target_id"] is not None:
        info += '<p class="bot-row__what">The one picked was deleted in Discord.</p>'
    if view.writes:
        pick = _pick(p, server, setup)
    elif p["state"] == "bound":
        pick = f'<p class="bot-target">{esc(_shown(p["kind"], p["target_name"]))}</p>'
    else:
        pick = '<p class="bot-target lanstage-muted">None picked</p>'
    act = ""
    if saved == name:
        act = '<p class="bot-saved" role="status">✓ Saved</p>'
    elif view.writes and p["state"] == "missing":
        # A Create the bot cannot use would make nothing: say what to give it instead (#893).
        lacks = _lacks(p, server)
        act = (
            _create(p, setup)
            if lacks is None
            else (
                f'<p class="bot-row__what">Give the bot\'s role “{esc(lacks)}” in Server settings'
                " → Roles to create it.</p>"
            )
        )
    return (
        f'<li class="bot-row" id="p-{esc(name)}">{info}</div>'
        f'<div class="bot-row__pick">{pick}</div>'
        f'<div class="bot-row__chip">{ui.status_chip(kind, label, words)}</div>'
        f'<div class="bot-row__act">{act}</div></li>'
    )


def _off_row(off: list[dict[str, Any]]) -> str:
    """The purposes whose feature is off, folded into one muted last row."""
    if not off:
        return ""
    names = " · ".join(f"{TITLES[p['purpose']]} ({OFF_WORDS[p['purpose']]})" for p in off)
    features = list(dict.fromkeys(FEATURE_OF.get(p["flag"] or "", "its feature") for p in off))
    listed = features[0] if len(features) == 1 else f"{', '.join(features[:-1])} or {features[-1]}"
    turn_on = f"turn on {listed}"
    return (
        '<li class="bot-offrow"><b>Not on at this event</b>'
        f'<span>{esc(names)} — <a href="{BASE}/commands">{esc(turn_on)}</a></span></li>'
    )


def _listed(names: list[str]) -> str:
    return names[0] if len(names) == 1 else f"{', '.join(names[:-1])} and {names[-1]}"


def _plural(n: int, word: str) -> str:
    return f"{n} {word}{'s' if n != 1 else ''}"


def made_notice(made: str, purposes: list[dict[str, Any]]) -> str:
    """After Create: what it made (the API's `created`, which discord.js brings back as names
    of the catalogue only), then that everything is set or what is still missing, named."""
    kinds = [BY_NAME[n].kind for n in made.split(",") if n in BY_NAME]
    roles = kinds.count("role")
    parts = [_plural(len(kinds) - roles, "channel")] if len(kinds) > roles else []
    parts += [_plural(roles, "role")] if roles else []
    said = f"Created {' and '.join(parts)}." if parts else "Nothing was created."
    left = [
        TITLES[p["purpose"]] + (" (role)" if p["kind"] == "role" else "")
        for p in purposes
        if p["state"] == "missing"
    ]
    if not left:
        return ui.notice("ok", f"{said} Everything is set.")
    return ui.notice("warn", f"{said} Still missing: {_listed(left)}. The check says why.")


def channels(
    view: View,
    purposes: list[dict[str, Any]],
    server: live.Server,
    setup: bool,
    query: Mapping[str, str],
) -> str:
    """Channels (item 9 of #876, beside mockup 03): one list per section, a row per purpose;
    the purposes whose feature is off folded into the last row."""
    on = [p for p in purposes if p["state"] != "not_on"]
    missing = sum(1 for p in on if p["state"] == "missing")
    makeable = sum(1 for p in on if p["state"] == "missing" and _lacks(p, server) is None)
    if missing:
        summary = f"<b>{missing} missing</b> · {len(on) - missing} set"
        if view.writes:
            summary += " · pick one, or let the bot make them" if makeable else " · pick one"
    else:
        summary = f"<b>All {len(on)} set</b>"
        summary += " · picking another saves at once" if view.writes else ""
    actions = ""
    if view.writes and makeable:
        done = f"{here('/channels', setup)}{'&' if setup else '?'}done=made"
        create = button(f"Create the {makeable} missing", "primary")
        actions += form("/api/bot/guild/purposes/create-missing", "POST", done, create, made=True)
    next_step = "secondary" if view.writes and makeable else "primary"
    actions += link(here("/check", setup), "Next: run the check", next_step)
    notice = made_notice(query.get("made", ""), purposes) if query.get("done") == "made" else ""
    head = (
        f'{notice}<div class="bot-bar"><p class="lanstage-muted bot-sum">{summary}</p>'
        f'<div class="lanstage-cluster">{actions}</div></div>'
    )
    saved = query.get("saved", "")
    out = head
    for (title, about), roles in zip(SECTIONS, (False, True), strict=True):
        mine = [p for p in purposes if (BY_NAME[p["purpose"]].kind == "role") == roles]
        rows = "".join(_row(view, p, server, setup, saved) for p in mine if p["state"] != "not_on")
        off = _off_row([p for p in mine if p["state"] == "not_on"])
        out += (
            f'<div class="bot-sec"><h2 class="bot-h2">{title}</h2>'
            f'<p class="bot-h2sub">{about}</p></div>'
            f'<ul class="bot-list">{rows}{off}</ul>'
        )
    return out


def _where(row: dict[str, Any]) -> str:
    where = row["where"]
    return _shown(where.get("type") or "", where.get("name") or "it")


def row_words(row: dict[str, Any]) -> str:
    """What one row of the check found, in words; its fix is the contract's own sentence."""
    need, ok = row["need"], row["ok"]
    if need == "purpose":
        return f"No {row['where']['type']} picked"
    if need == "permission":
        if ok:
            return f"Has what it needs in {_where(row)}"
        missing = " and ".join(f"“{m}”" for m in row["missing"])
        return f"Lacks {missing} in {_where(row)}"
    if need == "intent":
        return f"The {row['where']['name']} is {'on' if ok else 'off'}"
    role = row["where"].get("name")
    return f"The bot's role is {'above' if ok else 'not above'} {role}"


def _fix_action(view: View, feature: dict[str, Any]) -> str:
    """The one fix the bot makes itself for this feature, if any (contracts/bot.md, Fixes the
    bot makes itself)."""
    if not view.writes:
        return ""
    actions = {r["fix_action"] for r in feature["rows"] if r["fix_action"]}
    if "allow_in_channel" in actions:
        field = f'<input type="hidden" name="feature" value="{esc(feature["feature"])}">'
        return form(
            "/api/bot/guild/check/fix",
            "POST",
            f"{BASE}/check?done=fixed",
            field + button("Fix it"),
        )
    if "create_missing" in actions:
        return form(
            "/api/bot/guild/purposes/create-missing",
            "POST",
            f"{BASE}/check?done=created",
            button("Create it"),
        )
    return ""


def _feature(view: View, feature: dict[str, Any]) -> str:
    name, state = feature["feature"], feature["state"]
    label = FEATURE_LABELS.get(name, name)
    if state == "not_on":
        text = '<p class="lanstage-muted">Not on at this event</p>'
        mark = '<span class="bot-mark bot-mark--plain" aria-hidden="true"></span>'
    elif state == "ok":
        found = " · ".join(row_words(r) for r in feature["rows"]) or "Ready"
        text = f"<p>{esc(found)}</p>"
        mark = f'<span class="bot-mark bot-mark--ok">{ui.icon("check-circle")}</span>'
    else:
        gaps = [r for r in feature["rows"] if not r["ok"]]
        text = "".join(
            f'<p>{esc(row_words(r))}</p><p class="bot-fix">Fix: {esc(r["fix"])}</p>' for r in gaps
        )
        mark = f'<span class="bot-mark bot-mark--degraded">{ui.icon("warn")}</span>'
    return (
        f'<li class="bot-check bot-check--{state}" data-feature="{esc(name)}">{mark}'
        f'<p class="bot-check__name">{esc(label)}</p><div class="bot-check__what">{text}</div>'
        f"{_fix_action(view, feature) if state == 'gaps' else ''}</li>"
    )


def check(view: View, result: dict[str, Any], setup: bool) -> str:
    """Check (mockup 04): a row per feature, only the gaps coloured; on a phone the gaps first
    and the ready ones in one line."""
    gaps = result["gaps"]
    when = time_words(result["checked_at"], view.zone, view.now)
    title = f"{gaps} thing{'s' if gaps != 1 else ''} to fix" if gaps else "Everything ready"
    ico = "warn" if gaps else "check-circle"
    again = form(
        "/api/bot/guild/check",
        "POST",
        f"{here('/check', setup)}{'&' if setup else '?'}done=checked",
        button("Check again"),
    )
    head = (
        f'<div class="bot-bar"><p class="bot-check-head">{ui.icon(ico)}{esc(title)} · '
        f"checked {esc(when)}</p>{again}</div>"
    )
    ready = [
        FEATURE_LABELS.get(f["feature"], f["feature"])
        for f in result["features"]
        if f["state"] == "ok"
    ]
    summary = ""
    if ready and gaps:
        summary = (
            f'<li class="bot-check bot-check--summary"><p class="bot-check__name">'
            f'{len(ready)} more are ready</p><p class="lanstage-muted lanstage-small">'
            f"{esc(' · '.join(ready))}</p></li>"
        )
    rows = "".join(_feature(view, f) for f in result["features"])
    return f'{head}<ul class="bot-checks">{rows}{summary}</ul>'
