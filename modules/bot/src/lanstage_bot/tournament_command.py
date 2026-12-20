"""`/tournament` (#129; the legacy set, on contracts/tournament.md): a quick way in from Discord.
`register` is the `/finals` pattern: one private answer with a button per session, joining with
one tap and leaving behind a Yes / No. `schedule`, `my-registrations` and `leaderboard` read, and
`crew` links the crew page. Every call is the person's own, through the acting token, so the
tournament module decides who may join, leave or see the crew page; the bot only says it."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from .clock import hhmm, zone
from .components import Component
from .days import SHORT
from .framework import Button, Command, Context, NeedsSignIn, Refused, Reply, Subcommand
from .guard import strip_foreign_links
from .texts import language, pick

API = "/api/tournament"
MY_PAGE, STANDINGS_PAGE, CREW_PAGE = "/tournament/", "/tournament/standings", "/tournament/crew"
SESSION_BUTTONS = 20
"""Discord takes 25 buttons in five rows: the sessions' and the page's link."""
BOARD_ROWS = 10
EMBED_TEXT = 3900
"""Under Discord's 4096 characters of an embed's text, with room for the "more" line."""

SAY: dict[str, dict[str, str]] = {
    "register_title": {"en": "Sign up at {event}", "fi": "Ilmoittaudu: {event}"},
    "nothing_open": {
        "en": "No session is open for sign-up at {event} right now.",
        "fi": "Tapahtumassa {event} ei ole juuri nyt avoimia ilmoittautumisia.",
    },
    "count": {"en": "{n} signed up", "fi": "{n} ilmoittautunut"},
    "count_of": {"en": "{n}/{places} signed up", "fi": "{n}/{places} ilmoittautunut"},
    "closes": {"en": "closes {time}", "fi": "sulkeutuu {time}"},
    "full": {"en": "full", "fi": "täynnä"},
    "in": {"en": "you're in", "fi": "olet mukana"},
    "cant": {"en": "you can't make it", "fi": "et pääse"},
    "join": {"en": "Join · {session}", "fi": "Mukaan · {session}"},
    "leave": {"en": "Leave · {session}", "fi": "Poistu · {session}"},
    "cant_button": {"en": "I can't make it · {session}", "fi": "En pääse · {session}"},
    "more": {"en": "More sessions on My sessions.", "fi": "Lisää sessioita Omissa sessioissa."},
    "my_sessions": {"en": "My sessions", "fi": "Omat sessiot"},
    "joined": {
        "en": "You're in: **{name}**, {when}. Sign-up closes at {time}.",
        "fi": "Olet mukana: **{name}**, {when}. Ilmoittautuminen sulkeutuu klo {time}.",
    },
    "ask_leave": {"en": "Leave **{name}**, {when}?", "fi": "Poistutaanko: **{name}**, {when}?"},
    "ask_cant": {
        "en": "Tell the crew you can't make it to **{name}**, {when}?",
        "fi": "Kerrotaanko crew'lle, ettet pääse: **{name}**, {when}?",
    },
    "yes_leave": {"en": "Yes, leave", "fi": "Kyllä, poistu"},
    "yes_cant": {"en": "Yes, tell the crew", "fi": "Kyllä, kerro crew'lle"},
    "no": {"en": "No", "fi": "Ei"},
    "unchanged": {"en": "Nothing changed.", "fi": "Mitään ei muutettu."},
    "left": {
        "en": "You left **{name}**. Your place is free for someone else.",
        "fi": "Poistuit: **{name}**. Paikkasi vapautui muille.",
    },
    "marked": {
        "en": "The crew sees that you can't make it to **{name}**."
        " They keep your place or free it.",
        "fi": "Crew näkee, ettet pääse: **{name}**. He pitävät paikkasi tai vapauttavat sen.",
    },
    "schedule_title": {"en": "Tournament schedule · {event}", "fi": "Turnausohjelma · {event}"},
    "no_sessions": {
        "en": "No tournament sessions are scheduled at {event} yet.",
        "fi": "Tapahtumaan {event} ei ole vielä ajastettu turnaussessioita.",
    },
    "use_register": {
        "en": "Sign up with /tournament register or on My sessions.",
        "fi": "Ilmoittaudu komennolla /tournament register tai Omissa sessioissa.",
    },
    "mine_title": {"en": "Your sessions · {event}", "fi": "Omat sessiot · {event}"},
    "none_mine": {
        "en": "You have not signed up for a session yet. Use /tournament register.",
        "fi": "Et ole vielä ilmoittautunut sessioon. Käytä komentoa /tournament register.",
    },
    "board_title": {"en": "Standings · {tournament}", "fi": "Sarjataulukko · {tournament}"},
    "no_points": {
        "en": "No points yet: the standings fill after the first session.",
        "fi": "Pisteitä ei vielä ole: taulukko täyttyy ensimmäisen session jälkeen.",
    },
    "point": {"en": "{n} point ({played} played)", "fi": "{n} piste ({played} pelattu)"},
    "points": {"en": "{n} points ({played} played)", "fi": "{n} pistettä ({played} pelattu)"},
    "standings": {"en": "Standings", "fi": "Sarjataulukko"},
    "crew": {
        "en": "The sessions and the game master's timeline are on the crew page.",
        "fi": "Sessiot ja pelinjohtajan aikajana ovat crew-sivulla.",
    },
    "crew_page": {"en": "Crew page", "fi": "Crew-sivu"},
}
STATUS = {
    "scheduled": {"en": "sign-up not open yet", "fi": "ilmoittautuminen ei vielä auki"},
    "registration_open": {"en": "sign-up open", "fi": "ilmoittautuminen auki"},
    "registration_closed": {"en": "sign-up closed", "fi": "ilmoittautuminen suljettu"},
    "running": {"en": "playing now", "fi": "käynnissä"},
    "finished": {"en": "finished", "fi": "päättynyt"},
    "cancelled": {"en": "cancelled", "fi": "peruttu"},
}
MEDALS = {1: "🥇", 2: "🥈", 3: "🥉"}


def say(c: Context, key: str, **values: Any) -> str:
    return pick(SAY[key], c.caller.locale).format(**values)


def link(c: Context, label: str, path: str) -> list[Button]:
    url = c.page(path)
    return [] if url is None else [Button(say(c, label), url=url, style="link")]


async def act(c: Context, method: str, path: str, body: Any = None) -> Any:
    try:
        return await c.act("tournament", method, path, body)
    except Refused as refused:
        # The module checks membership on its own too (U12 B): the same answer as the token's.
        if refused.code == "not_a_member":
            raise NeedsSignIn() from refused
        raise


def _local(c: Context, value: Any) -> datetime:
    return datetime.fromisoformat(str(value)).astimezone(zone(c.time_zone))


def when(c: Context, s: dict[str, Any]) -> str:
    """ "Fri 18:00" in the event's time zone."""
    at = _local(c, s["starts_at"])
    return f"{SHORT[language(c.caller.locale)][at.weekday()]} {at:%H:%M}"


def name(c: Context, s: dict[str, Any]) -> str:
    """A session's name is the crew's words (a game the catalogue lacks is typed in)."""
    return strip_foreign_links(str(s.get("name") or ""), c.hosts)


def _count(c: Context, s: dict[str, Any]) -> str:
    n, places = s.get("registered_count", 0), s.get("places")
    return say(c, "count_of", n=n, places=places) if places else say(c, "count", n=n)


def _full(s: dict[str, Any]) -> bool:
    return bool(s.get("places")) and s.get("registered_count", 0) >= s["places"]


def _closes(s: dict[str, Any]) -> Any:
    return s.get("registration_reopened_until") or s.get("registration_closes_at")


def _fit(lines: list[str], more: str) -> str:
    """The lines that fit an embed, then `more` for the rest (the page has them all)."""
    kept: list[str] = []
    for line in lines:
        if sum(len(k) + 1 for k in kept) + len(line) > EMBED_TEXT:
            return "\n".join([*kept, more])
        kept.append(line)
    return "\n".join(kept)


def _mine(answer: Any) -> list[dict[str, Any]]:
    return [item for day in (answer or {}).get("days") or [] for item in day.get("sessions") or []]


def _register_line(c: Context, item: dict[str, Any]) -> str:
    s = item["session"]
    facts = [_count(c, s)]
    if item.get("registered"):
        facts.append(say(c, "cant" if item.get("state") == "cant_make_it" else "in"))
    elif _full(s):
        facts.append(say(c, "full"))
    else:
        facts.append(say(c, "closes", time=hhmm(_closes(s), c.time_zone)))
    return f"**{when(c, s)} · {name(c, s)}** · " + " · ".join(facts)


def _register_button(c: Context, item: dict[str, Any]) -> Button | None:
    s = item["session"]
    label = f"{when(c, s)} {name(c, s)}"
    if item.get("registered"):
        if item.get("state") != "registered":
            return None
        closed = s["status"] == "registration_closed"
        said = say(c, "cant_button" if closed else "leave", session=label)
        return Button(said[:80], step="leave", args=s["id"], style="danger")
    if _full(s):
        return None
    return Button(say(c, "join", session=label)[:80], step="join", args=s["id"], style="success")


async def register(c: Context) -> Reply:
    items = [
        item
        for item in _mine(await act(c, "GET", f"{API}/me/sessions"))
        if item["session"]["status"] == "registration_open"
        or (item.get("registered") and item["session"]["status"] == "registration_closed")
    ]
    # The final is by invitation (its players are the finalists): no one signs up for it.
    items = [i for i in items if not i["session"].get("is_final") or i.get("registered")]
    items.sort(key=lambda i: str(i["session"]["starts_at"]))
    if not items:
        return Reply(
            say(c, "nothing_open", event=c.event_name), buttons=link(c, "my_sessions", MY_PAGE)
        )
    shown = [b for i in items if (b := _register_button(c, i)) is not None][:SESSION_BUTTONS]
    text = _fit([_register_line(c, i) for i in items], say(c, "more"))
    embed = {"title": say(c, "register_title", event=c.event_name), "description": text}
    return Reply(embeds=[embed], buttons=shown + link(c, "my_sessions", MY_PAGE))


async def _ask_leave(c: Context, session_id: str) -> Reply:
    s = (await act(c, "GET", f"{API}/sessions/{session_id}"))["session"]
    closed = s["status"] != "registration_open"
    asked = say(c, "ask_cant" if closed else "ask_leave", name=name(c, s), when=when(c, s))
    yes = Button(say(c, "yes_cant" if closed else "yes_leave"), "leave_yes", s["id"], "danger")
    return Reply(asked, buttons=[yes, Button(say(c, "no"), "keep", style="secondary")])


async def _registration(c: Context, session_id: str, registered: bool) -> dict[str, Any]:
    path = f"{API}/sessions/{session_id}/registration/me"
    answer: dict[str, Any] = await act(c, "PUT", path, {"registered": registered})
    return answer


async def on_component(c: Context, component: Component, values: dict[str, str]) -> Reply:
    if component.step == "keep":
        return Reply(say(c, "unchanged"))
    if component.step == "leave":
        return await _ask_leave(c, component.args)
    if component.step == "leave_yes":
        answer = await _registration(c, component.args, False)
        said = "marked" if answer.get("state") == "cant_make_it" else "left"
        return Reply(say(c, said, name=name(c, answer["session"])))
    answer = await _registration(c, component.args, True)
    s = answer["session"]
    joined = say(c, "joined", name=name(c, s), when=when(c, s), time=hhmm(_closes(s), c.time_zone))
    return Reply(joined, buttons=link(c, "my_sessions", MY_PAGE))


async def schedule(c: Context) -> Reply:
    sessions = list((await act(c, "GET", f"{API}/sessions") or {}).get("sessions") or [])
    if not sessions:
        return Reply(
            say(c, "no_sessions", event=c.event_name), buttons=link(c, "my_sessions", MY_PAGE)
        )
    sessions.sort(key=lambda s: str(s["starts_at"]))
    lines: list[str] = []
    day = None
    for s in sessions:
        at = _local(c, s["starts_at"])
        if at.date() != day:
            day = at.date()
            lines.append(
                f"**{SHORT[language(c.caller.locale)][at.weekday()]} {at.day}.{at.month}.**"
            )
        facts = [] if s["status"] == "cancelled" else [_count(c, s)]
        open_now = s["status"] == "registration_open"
        status = "full" if open_now and _full(s) else None
        facts.append(say(c, status) if status else pick(STATUS[s["status"]], c.caller.locale))
        lines.append(f"{at:%H:%M} · **{name(c, s)}** · " + " · ".join(facts))
    embed = {
        "title": say(c, "schedule_title", event=c.event_name),
        "description": _fit(lines, say(c, "more")),
        "footer": {"text": say(c, "use_register")},
    }
    return Reply(embeds=[embed], buttons=link(c, "my_sessions", MY_PAGE))


async def my_registrations(c: Context) -> Reply:
    items = [i for i in _mine(await act(c, "GET", f"{API}/me/sessions")) if i.get("registered")]
    if not items:
        return Reply(say(c, "none_mine"), buttons=link(c, "my_sessions", MY_PAGE))
    lines = []
    for item in items:
        s = item["session"]
        facts = [pick(STATUS[s["status"]], c.caller.locale)]
        if item.get("state") == "cant_make_it":
            facts.append(say(c, "cant"))
        lines.append(f"**{when(c, s)} · {name(c, s)}** · " + " · ".join(facts))
    embed = {
        "title": say(c, "mine_title", event=c.event_name),
        "description": _fit(lines, say(c, "more")),
    }
    return Reply(embeds=[embed], buttons=link(c, "my_sessions", MY_PAGE))


async def _default_tournament(c: Context) -> dict[str, Any] | None:
    found = (await act(c, "GET", f"{API}/tournaments") or {}).get("tournaments") or []
    return found[0] if found else None  # the module lists the default first


async def leaderboard(c: Context) -> Reply:
    t = await _default_tournament(c)
    rows = []
    if t is not None:
        answer = await act(c, "GET", f"{API}/tournaments/{t['id']}/standings") or {}
        rows = list(answer.get("standings") or [])
    if not rows or t is None:
        return Reply(say(c, "no_points"), buttons=link(c, "standings", STANDINGS_PAGE))
    lines = []
    for row in rows[:BOARD_ROWS]:
        rank = int(row["rank"])
        player = strip_foreign_links(str((row.get("person") or {}).get("name") or ""), c.hosts)
        n = row["points"]
        points = say(c, "point" if n == 1 else "points", n=n, played=row.get("played", 0))
        lines.append(f"{MEDALS.get(rank, f'{rank}.')} **{player}** · {points}")
    title = say(c, "board_title", tournament=strip_foreign_links(str(t["name"]), c.hosts))
    embed = {"title": title, "description": "\n".join(lines)}
    return Reply(embeds=[embed], buttons=link(c, "standings", STANDINGS_PAGE))


async def crew(c: Context) -> Reply:
    t = await _default_tournament(c)
    if t is not None:
        # The crew page's own right check, read-only: the module answers missing_right to anyone
        # else, so only the crew gets the link (the page refuses others anyway).
        await act(c, "GET", f"{API}/tournaments/{t['id']}/history")
    return Reply(say(c, "crew"), buttons=link(c, "crew_page", CREW_PAGE))


async def run(c: Context) -> Reply:
    handlers = {
        "register": register,
        "schedule": schedule,
        "my-registrations": my_registrations,
        "leaderboard": leaderboard,
        "crew": crew,
    }
    return await handlers.get(c.subcommand or "", schedule)(c)


def _text(en: str, fi: str) -> dict[str, str]:
    return {"en": en, "fi": fi}


TOURNAMENT = Command(
    name="tournament",
    flag="tournament.enabled",
    description=_text("Tournament sign-up and schedule", "Turnauksen ilmoittautuminen ja ohjelma"),
    run=run,
    subcommands=(
        Subcommand("register", _text("Sign up for a session", "Ilmoittaudu sessioon")),
        Subcommand("schedule", _text("The sessions by day", "Sessiot päivittäin")),
        Subcommand("my-registrations", _text("The sessions you're in", "Sessiot, joissa olet")),
        Subcommand("leaderboard", _text("The season's standings", "Kauden sarjataulukko")),
        Subcommand("crew", _text("The crew page (crew only)", "Crew-sivu (vain crew)")),
    ),
    on_component=on_component,
    errors={
        "session_full": _text("That session is full.", "Sessio on täynnä."),
        "registration_closed": _text(
            "Sign-up for that session has closed. On My sessions you can ask the crew to let you"
            " in.",
            "Session ilmoittautuminen on sulkeutunut. Omissa sessioissa voit pyytää crew'ltä"
            " pääsyä mukaan.",
        ),
        "session_locked": _text(
            "That session has started. Ask the crew.", "Sessio on alkanut. Kysy crew'ltä."
        ),
        "session_cancelled": _text("That session was cancelled.", "Sessio on peruttu."),
        "final_by_invitation": _text(
            "The final is by invitation: its players are the season's finalists.",
            "Finaaliin kutsutaan: sen pelaajat ovat kauden finalistit.",
        ),
        "not_found": _text(
            "That session is gone. Run /tournament register again.",
            "Sessiota ei enää ole. Aja /tournament register uudelleen.",
        ),
        "event_archived": _text(
            "The event is over: sign-up is closed.", "Tapahtuma on ohi: ilmoittautuminen on kiinni."
        ),
        "missing_right": _text(
            "You need a tournament crew right for /tournament crew.",
            "Tarvitset turnauksen crew-oikeuden komentoon /tournament crew.",
        ),
        "admin_access_restricted": _text(
            "The crew page opens only from where the event allows its admin pages.",
            "Crew-sivu aukeaa vain sieltä, mistä tapahtuma sallii hallintasivut.",
        ),
    },
)
