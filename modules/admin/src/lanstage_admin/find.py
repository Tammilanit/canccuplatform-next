"""Finding an organiser page or a setting by its name (#1605; contracts/admin.md, Find): the
answer the menu's find field (packages/ui find.js) asks for as it is typed. It reads nothing from
the modules: the pages are the menu's (packages/ui menu.json, kit-py's copy) and the settings the
ones admin declares, each found by its name, its group and a few everyday words (`words`), and
only what the person may open. A wrong, missing, extra or swapped letter, and the case, don't
matter."""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass

from lanstage_kit import KitError
from lanstage_kit.rights import Session
from lanstage_kit.settings_rights import may_read_settings
from lanstage_kit.ui import menu_for
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from .alert_settings import GROUP as ALERTS_GROUP
from .declarations import Group, Setting
from .pages import BASE, SETTINGS_TABS, event_of, part_name
from .service import Service
from .settings_access import ReadSession

# The field shows the best few; a word that matches many (a part's name) is narrowed by typing on.
MOST = 8
# A wrong letter is forgiven from this many letters on: in a shorter word it finds too much.
FUZZY_FROM = 4
# What Health's alert form needs (alert_pages.py); the alerts are admin's settings shown there.
ALERTS_RIGHT = "admin.health.read"
# The id of a setting's field on the page that draws it: Food's own tab names its fields itself.
FIELD_IDS = {"pizza": "pizza-"}
# Groups whose fields a page draws only some of the time: Food's AI reader, only once Integrations
# has a key (#1586), which admin does not know. A result there could open on nothing.
NOT_FOUND = {("pizza", "reader")}
# The contract's limit on `q`: matching works through each typed word for every entry, inside the
# request, so a long `q` would hold admin's other requests while it runs.
MOST_TYPED = 200
JOINERS = re.compile("(?<=\\w)['\u2019\\-](?=\\w)")
# Between the parts of where a result is, as in "Settings, General, Time and language".
SEP = " \u203a "
NOT_WORD = re.compile(r"[^0-9a-z]+")


@dataclass(frozen=True)
class Entry:
    label: str
    where: str
    href: str
    named: tuple[str, ...]  # the words of its label
    known: tuple[str, ...]  # where it is, and its everyday words

    def as_json(self) -> dict[str, str]:
        return {"label": self.label, "where": self.where, "href": self.href}


def _plain(text: str) -> str:
    plain = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in plain if not unicodedata.combining(c))


def words(text: str) -> list[str]:
    """Lower-case words without accents; "Wi-Fi" is "wifi", as people type it either way."""
    return [w for w in NOT_WORD.split(JOINERS.sub("", _plain(text))) if w]


def _index(*texts: str) -> tuple[str, ...]:
    """A text's words, and the parts of each joined one too: "Check-in" is found by "check in"."""
    out: list[str] = []
    for text in texts:
        out += words(text) + [w for w in NOT_WORD.split(_plain(text)) if w]
    return tuple(dict.fromkeys(out))


def _apart(a: str, b: str) -> int:
    """Letters changed, added, dropped or swapped between `a` and `b` (optimal string alignment),
    stopping early at 2: only 0 and 1 matter here."""
    if abs(len(a) - len(b)) > 1:
        return 2
    prev2: list[int] = []
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        row = [i] + [0] * len(b)
        for j, cb in enumerate(b, 1):
            row[j] = min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (ca != cb))
            if i > 1 and j > 1 and ca == b[j - 2] and a[i - 2] == cb:
                row[j] = min(row[j], prev2[j - 2] + 1)
        if min(row) > 1:
            return 2
        prev2, prev = prev, row
    return prev[-1]


def _fit(typed: str, word: str) -> int:
    """How well one typed word fits one word: 3 the same, 2 its start, 1 a letter off (the whole
    word, or its start while it is still being typed), 0 not at all."""
    if word == typed:
        return 3
    if word.startswith(typed):
        return 2
    if len(typed) < FUZZY_FROM:
        return 0
    if _apart(typed, word) <= 1:
        return 1
    starts = (word[:n] for n in (len(typed) - 1, len(typed), len(typed) + 1) if n < len(word))
    return 1 if len(typed) > FUZZY_FROM and any(_apart(typed, s) <= 1 for s in starts) else 0


def _score(typed: list[str], entry: Entry) -> tuple[int, bool]:
    """0 when a typed word fits nowhere; else higher for its name over where it is, and for
    whole words over starts over a letter off. Its whole name typed comes first. And whether
    every typed word fits as typed (no letter off)."""
    total, exact = 0, True
    for t in typed:
        named = max((_fit(t, w) for w in entry.named), default=0)
        known = max((_fit(t, w) for w in entry.known), default=0)
        if max(named, known) == 0:
            return 0, False
        exact = exact and max(named, known) > 1
        total += max(named * 2, known)
    if typed == words(entry.label):
        total += 100
    elif words(entry.label)[: len(typed)] == typed:
        total += 10
    return total, exact


def find(typed: str, entries: Iterable[Entry]) -> list[Entry]:
    """The entries every typed word fits, best first; ties keep the menu's order. A letter off
    counts only while nothing fits as typed: "wifi" is the Wi-Fi word, never Games' "wiki"."""
    query = words(typed)
    if not query:
        return []
    scored = [(*_score(query, e), n, e) for n, e in enumerate(entries)]
    scored = [x for x in scored if x[0] > 0]
    if any(exact for _, exact, _, _ in scored):
        scored = [x for x in scored if x[1]]
    scored.sort(key=lambda x: (-x[0], x[2]))
    return [e for _, _, _, e in scored[:MOST]]


def page_entries(session: Session, off: Iterable[str]) -> list[Entry]:
    """The menu's pages this person may open, as the menu shows them."""
    return [
        Entry(
            i["label"],
            g["label"] or "Menu",
            i["href"],
            _index(i["label"]),
            _index(g["label"], *i.get("words", [])),
        )
        for g in menu_for(session, tuple(off))
        for i in g["items"]
    ]


def _place(module: str, group: Group) -> tuple[str, str]:
    """Where a group's settings are drawn: the page's address and the words for it."""
    if module == "admin" and group.id == ALERTS_GROUP:
        return f"{BASE}/health-view/alerts", SEP.join(("Health", "Alerts"))
    if module in SETTINGS_TABS:
        return SETTINGS_TABS[module], SEP.join((part_name(module), "Settings", group.label))
    name = part_name(module, settings=True)
    return f"{BASE}/settings/{module}", SEP.join(("Settings", name, group.label))


def setting_entries(service: Service, session: Session, off: Iterable[str]) -> list[Entry]:
    """Every declared setting whose page this person may open, but a part's that is off."""
    out: list[Entry] = []
    for module, settings in service.declarations.items():
        if module in off:
            continue
        by_key: dict[str, Setting] = {s.key: s for s in settings}
        for group in service.groups.get(module, []):
            if (module, group.id) in NOT_FOUND:
                continue
            alerts = module == "admin" and group.id == ALERTS_GROUP
            may = session.has(ALERTS_RIGHT) if alerts else may_read_settings(session.rights, module)
            if not may:
                continue
            href, where = _place(module, group)
            href += "#" + FIELD_IDS.get(module, "lanstage-field-")
            out += [
                Entry(s.label, where, href + s.key, _index(s.label), _index(where, *s.words))
                for s in (by_key[k] for k in group.keys)
            ]
    return out


def find_routes(service: Service, read: ReadSession) -> list[Route]:
    async def find_api(request: Request) -> Response:
        session = await read(request.headers.get("cookie"))
        typed = request.query_params.get("q", "")
        if len(typed) > MOST_TYPED:
            raise KitError(
                f"q: at most {MOST_TYPED} characters", status=400, code="invalid_request"
            )
        event = await event_of(request)
        off = event.off if event is not None else ()
        entries = page_entries(session, off) + setting_entries(service, session, off)
        found = find(typed, entries)
        return JSONResponse({"results": [e.as_json() for e in found]})

    return [Route("/api/admin/find", find_api, methods=["GET"])]
