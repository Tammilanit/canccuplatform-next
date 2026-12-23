"""`/internal/bot/presence/playing` and `/voice` (contracts/bot.md, Who plays what: For the
screens), for the screen module's `now_playing` and `voice_rooms`, and the members' read of who
plays, `GET /api/bot/presence/playing`. Any container answers: the live state is read back from
Valkey, where the client's holder writes it behind every few seconds (live.py).

Players are named by their nick on the event's Discord, signed in to the platform or not (#1494;
0034: nicks are public); voice rooms stay counts. No user id or person's Discord id leaves here
(a detected game's application id names a game). Every person is counted, bots aside
(contracts/bot.md, Who is left out)."""

from __future__ import annotations

import json
from collections import Counter, defaultdict
from datetime import datetime
from typing import Any

from lanstage_kit import KitError, ServiceForbidden, TenantResolver, tenant_scope
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.routing import Route

from . import enabled, store
from .access import deps, is_member, tenant_of
from .catalogue import Catalogue
from .counts import iso
from .deps import Deps
from .live import AS_OF, GuildLive, live_key

MAX_LISTED = 100
"""The most games a caller may list before `others_players` (Screen lists twelve)."""

SERVING = ("ready", "rate_limited")
"""A client's statuses in which its gateway still follows the guild: a rate limit holds REST
calls back, not the gateway's events."""


async def screen_event(request: Request, module: str = "screen") -> dict[str, Any]:
    """The event an internal read names, for `module` alone (the screens', or games' order)."""
    caller = request.state.service
    if caller != module:
        raise ServiceForbidden(f"module {caller} may not read this")
    resolver: TenantResolver = request.app.state.tenants
    # by_id answers None for an id that is not one, before any request.
    ctx = await resolver.by_id(request.query_params.get("tenant_id", ""))
    if ctx is None:
        raise KitError("no such event", status=404, code="not_found")
    return dict(ctx)


async def _live(d: Deps, ctx: dict[str, Any], flag: str) -> tuple[GuildLive, str] | None:
    """The event's live state and its `as_of`, or None while the answer is not available: no
    guild bound, the client not serving, the feed's flag off, the bot switched off (#745) or the
    event archived."""
    tenant = ctx["tenant_id"]
    if ctx["status"] == "archived" or not ctx["flags"].get(flag, False):
        return None
    if ctx["flags"].get(enabled.FLAG, True) is False:
        return None
    with tenant_scope(tenant):
        async with d.db.tenant(tenant) as conn:
            bound = await store.binding(conn)
            row = await store.connection(conn)
    if bound is None:
        return None
    own = row is not None and row["mode"] == "own"
    application_id = row["application_id"] if own else bound["application_id"]
    seen = await d.board.read(application_id)
    as_of = await d.keys.get(live_key(tenant, AS_OF))
    if seen is None or seen["status"] not in SERVING or as_of is None:
        return None
    live = GuildLive(tenant)
    await live.load(d.keys)
    return live, iso(datetime.fromisoformat(as_of))


Detected = tuple[str, str]
"""("discord", application id): a game Discord detected, while the bot holds no catalogue."""


def _players(
    live: GuildLive,
    cat: Catalogue,
    names: dict[str, str],
    people: list[set[Any]],
    who: dict[Any, list[str]],
) -> tuple[Counter[Any], dict[str, Counter[str]]]:
    """Players per game id and per `Detected` game: each person once per game, however many of
    their activities match it; an ignored game's activities and those that are no game nowhere
    (contracts/bot.md, For the screens). Also each detected game's spellings, each person once
    per spelling. `names` gets each game's name; `people` each player's games, naming nobody;
    `who` each game's players by nick, those with one (live.py keeps a player's nick)."""
    out: Counter[Any] = Counter()
    spellings: dict[str, Counter[str]] = defaultdict(Counter)
    bots = live.presence.bots()
    nicks = live.activities.nicks
    for uid, raw in live.activities.playing.values.items():
        if uid in bots:
            continue
        played: set[Any] = set()
        spelt: set[tuple[str, str]] = set()
        for app, name in json.loads(raw):
            # #916's interim rule, until the bot holds a copy of the catalogue: an activity Discord
            # detected as a game (it carries an application id, its name the application's) is
            # named by Discord. Free text never is. Once it holds one, the list and the event's
            # moderation (ignoring, merging) alone decide.
            shown = " ".join(str(name).split())
            if cat.interim and app is not None and shown:
                played.add(("discord", app))
                spelt.add((app, shown))
                continue
            game = cat.place(name, app)
            if not isinstance(game, dict):  # ignored, or no game: neither listed nor counted
                continue
            names[str(game["id"])] = str(game["name"])
            played.add(game["id"])
        out.update(played)
        if played:
            people.append(played)
        nick = nicks.get(uid)
        if nick is not None:
            for key in played:
                who.setdefault(key, []).append(nick)
        for app, shown in spelt:
            spellings[app][shown] += 1
    return out, spellings


def _entry(key: Any, count: int, names: dict[str, str], spellings: dict[str, Counter[str]]) -> Any:
    if isinstance(key, tuple):
        app = key[1]
        # The spelling most players carry; among equals the first in order, so every read agrees.
        name = max(sorted(spellings[app]), key=spellings[app].__getitem__)
        return {"game_id": None, "application_id": app, "name": name, "player_count": count}
    return {"game_id": key, "name": names[key], "player_count": count}


def _named(nicks: list[str]) -> list[str]:
    """A game's players by nick: without case, then as written, so every read lists them alike."""
    return sorted(nicks, key=lambda n: (n.casefold(), n))


async def _games(d: Deps, tenant: str, live: GuildLive) -> tuple[list[Any], Any]:
    """Every game played now, most players first, each with its players' nicks where it has
    any; and the `others_players` count for a cut at n games."""
    names: dict[str, str] = {}
    people: list[set[Any]] = []
    who: dict[Any, list[str]] = {}
    counted, spellings = _players(live, await d.catalogue(tenant), names, people, who)
    listed = []
    for key, n in counted.items():
        entry = _entry(key, n, names, spellings)
        listed.append({**entry, "names": _named(who[key])} if key in who else entry)
    # Most players first; among equals by name. A detected game with no name to show is counted,
    # never named (#916's rule).
    listed.sort(key=lambda g: (-g["player_count"], g["name"] is None, g["name"] or ""))
    return listed, lambda n: _past(counted, people, n)


def _listed(request: Request) -> int | None:
    raw = request.query_params.get("listed")
    if raw is None:
        return None
    # isdigit() alone takes digits such as "²" that int() refuses.
    if not (raw.isascii() and raw.isdigit()) or int(raw) > MAX_LISTED:
        raise KitError(
            f"listed is a whole number from 0 to {MAX_LISTED}", status=400, code="invalid_request"
        )
    return int(raw)


def _screen_key(key: Any) -> str:
    """A game's key as Screen ranks its ties by: the game id, else `discord:<application id>`."""
    return f"discord:{key[1]}" if isinstance(key, tuple) else str(key)


def _past(counted: Counter[Any], people: list[set[Any]], listed: int) -> int:
    """The people playing any game past the first `listed`, each once (#1386): the busiest first,
    among equals by Screen's key, so Screen's twelve rows and this count cut the list alike."""
    ranked = sorted(counted, key=lambda k: (-counted[k], _screen_key(k)))
    shown = set(ranked[:listed])
    return sum(1 for played in people if not played <= shown)


async def playing(request: Request) -> Response:
    d = deps(request)
    ctx = await screen_event(request)
    listed_n = _listed(request)
    found = await _live(d, ctx, "bot.presence")
    if found is None:
        return JSONResponse({"available": False, "as_of": None, "games": []})
    live, as_of = found
    listed, past = await _games(d, ctx["tenant_id"], live)
    others = {} if listed_n is None else {"others_players": past(listed_n)}
    return JSONResponse({"available": True, "as_of": as_of, "games": listed, **others})


async def members_playing(request: Request) -> Response:
    """`GET /api/bot/presence/playing?game_id=`: who plays what, for a signed-in member of the
    event (the hub's game pages) or the crew's `bot.presence.read`; a guest gets 401."""
    d = deps(request)
    ctx = tenant_of(request)
    session = await d.rights.session(request.headers.get("cookie"))
    if not (is_member(session) or session.has("bot.presence.read")):
        raise KitError("not a member of this event", status=403, code="not_a_member")
    found = await _live(d, dict(ctx), "bot.presence")
    if found is None:
        return JSONResponse({"available": False, "as_of": None, "games": []})
    live, as_of = found
    listed, _ = await _games(d, ctx["tenant_id"], live)
    games = []
    for g in listed:
        # A game Discord detected before the bot holds the list has the id the games module
        # gives it, `g_<application id>` (contracts/games.md, The catalogue).
        gid = g["game_id"] if g["game_id"] is not None else f"g_{g['application_id']}"
        games.append(
            {
                "game_id": gid,
                "name": g["name"],
                "player_count": g["player_count"],
                # Platform accounts are not told from Discord ids yet (#853): everyone is in
                # `names`, by nick.
                "players": [],
                "names": g.get("names", []),
            }
        )
    wanted = request.query_params.get("game_id")
    if wanted is not None:
        games = [g for g in games if g["game_id"] == wanted]
    return JSONResponse({"available": True, "as_of": as_of, "games": games})


async def voice(request: Request) -> Response:
    d = deps(request)
    ctx = await screen_event(request)
    found = await _live(d, ctx, "bot.voice")
    if found is None:
        return JSONResponse({"available": False, "as_of": None, "channels": []})
    live, as_of = found
    _, rooms = live.voice.count(live.presence.bots(), live.channels.voice_rooms())
    return JSONResponse({"available": True, "as_of": as_of, "channels": rooms})


PUBLIC = [Route("/api/bot/presence/playing", members_playing, methods=["GET"])]

ROUTES = [
    Route("/internal/bot/presence/playing", playing, methods=["GET"]),
    Route("/internal/bot/presence/voice", voice, methods=["GET"]),
]
