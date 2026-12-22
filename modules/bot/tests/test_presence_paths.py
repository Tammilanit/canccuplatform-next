"""The module paths for Screen (contracts/bot.md, Who plays what: For the screens): per game and
per public voice room, counts only, from the live state in Valkey, for the screen module alone."""

from __future__ import annotations

import json
from datetime import timedelta
from typing import Any

import pytest
from conftest import NOW, SHARED_ID, Env
from lanstage_kit import ServiceIdentity

from lanstage_bot.catalogue import Catalogue
from lanstage_bot.live import GuildLive

KEY = b"k" * 32
GUILD = "300000000000000001"
FLAGS = {"bot.presence": True, "bot.voice": True, "bot.members": True, "bot.messages": True}


def snapshot() -> dict[str, Any]:
    def playing(uid: str, *activities: tuple[str, str | None]) -> dict[str, Any]:
        acts = [{"name": n, "type": 0, "application_id": a} for n, a in activities]
        return {"user": {"id": uid}, "status": "online", "activities": acts}

    return {
        "id": GUILD,
        "member_count": 6,
        "roles": [{"id": GUILD, "permissions": str(1 << 10)}],
        "channels": [
            {"id": "v1", "type": 2, "name": "Lobby", "permission_overwrites": []},
            {"id": "v2", "type": 2, "name": "Match 3 · Team A", "permission_overwrites": []},
            {
                "id": "v3",
                "type": 2,
                "name": "Crew room",
                "permission_overwrites": [{"id": GUILD, "allow": "0", "deny": str(1 << 10)}],
            },
        ],
        "members": [
            *({"user": {"id": u}} for u in ("1", "2", "3", "4", "5")),
            {"user": {"id": "9", "bot": True}},
        ],
        "presences": [
            # One person with two activities of one game counts once for it.
            playing("1", ("Demo Arena", "700"), ("demo arena ", None)),
            playing("2", ("Demo Arena", "700")),
            playing("3", ("Space Racer", None)),
            playing("4", ("Hidden Thing", "800"), ("Some free text", None)),
            playing("5", ("Another free text", None)),
            playing("9", ("Demo Arena", "700")),
        ],
        "voice_states": [
            {"user_id": "1", "channel_id": "v1"},
            {"user_id": "2", "channel_id": "v1"},
            {"user_id": "3", "channel_id": "v2"},
            {"user_id": "4", "channel_id": "v3"},
            {"user_id": "9", "channel_id": "v1", "member": {"user": {"id": "9", "bot": True}}},
        ],
    }


CATALOGUE = [
    {
        "id": "g_arena",
        "name": "Demo Arena",
        "status": "active",
        "discord": {"application_ids": ["700"], "name_aliases": ["Demo Arena"]},
    },
    {
        "id": "g_racer",
        "name": "Space Racer",
        "status": "active",
        "discord": {"application_ids": [], "name_aliases": ["Space Racer"]},
    },
    {
        "id": "g_hidden",
        "name": "Hidden Thing",
        "status": "hidden",
        "discord": {"application_ids": ["800"], "name_aliases": []},
    },
]


def screen(module: str = "screen") -> dict[str, str]:
    return ServiceIdentity(module, KEY).headers("bot")


async def serving(env: Env, *, status: str = "ready") -> None:
    """ev-a bound to GUILD on the shared client in `status`, with its live state written."""
    env.contexts["ev-a"]["flags"] = dict(FLAGS)
    await env.sql(
        "ev-a",
        "INSERT INTO bot_bindings (guild_id, guild_name, application_id) VALUES ($1, 'G', $2)",
        GUILD,
        SHARED_ID,
    )
    await env.deps.board.publish(
        SHARED_ID, {"status": status, "error_code": None, "since": ""}, None
    )
    live = GuildLive("ev-a")
    live.apply("GUILD_CREATE", snapshot())
    await live.flush(env.keys, NOW)


async def get(env: Env, path: str, tenant: str = "ev-a", module: str = "screen") -> Any:
    async with env.client("bot:8080") as c:
        return await c.get(
            f"/internal/bot/presence/{path}?tenant_id={tenant}", headers=screen(module)
        )


@pytest.fixture
def catalogue(env: Env) -> None:
    async def games(tenant: str) -> Catalogue:
        return Catalogue(CATALOGUE)

    env.deps.catalogue = games


async def test_playing_counts_players_per_game_and_names_nobody(env: Env, catalogue: None) -> None:
    await serving(env)
    r = await get(env, "playing")
    assert r.status_code == 200
    body = r.json()
    assert body == {
        "available": True,
        "as_of": "2026-11-27T10:00:00Z",
        "games": [
            {"game_id": "g_arena", "name": "Demo Arena", "player_count": 2},
            # What is no game, and the ignored game, are left out: no `game_id: null` entry.
            {"game_id": "g_racer", "name": "Space Racer", "player_count": 1},
        ],
    }
    text = json.dumps(body)
    assert "free text" not in text and "Hidden Thing" not in text
    assert not any(uid in text for uid in ('"1"', '"2"', '"9"'))


async def test_without_a_catalogue_discord_detected_games_are_named(env: Env) -> None:
    # #916: until the Games track serves a catalogue, an activity Discord detected as a game (it
    # carries an application id) is listed by its name, keyed by that id; free text stays unnamed.
    await serving(env)
    body = (await get(env, "playing")).json()
    assert body["games"] == [
        {"game_id": None, "application_id": "700", "name": "Demo Arena", "player_count": 2},
        {"game_id": None, "application_id": "800", "name": "Hidden Thing", "player_count": 1},
    ]
    text = json.dumps(body)
    assert "free text" not in text and "Space Racer" not in text


async def test_a_detected_game_takes_the_spelling_most_players_carry(env: Env) -> None:
    await serving(env)
    live = GuildLive("ev-a")
    await live.load(env.keys)
    for uid, acts in (
        ("1", [["700", " Demo  Arena "]]),
        ("2", [["700", "Demo Arena"]]),
        ("3", [["700", "Demo Arena"]]),
        ("4", [["800", "   "]]),
        ("5", [[None, "Another free text"]]),
    ):
        live.activities.playing.set(uid, json.dumps(acts))
    await live.flush(env.keys, NOW)
    body = (await get(env, "playing")).json()
    assert body["games"] == [
        {"game_id": None, "application_id": "700", "name": "Demo Arena", "player_count": 3},
        # A detected game with no name to show, and free text, are not counted.
    ]


async def test_with_a_catalogue_its_names_win_and_unmatched_ids_stay_unnamed(env: Env) -> None:
    renamed = [{**CATALOGUE[0], "name": "Arena of the Catalogue"}]

    async def games(tenant: str) -> Catalogue:
        return Catalogue(renamed)

    env.deps.catalogue = games
    await serving(env)
    body = (await get(env, "playing")).json()
    # The catalogue is there, so an id it does not know ("800") is no game: not counted.
    assert body["games"] == [
        {"game_id": "g_arena", "name": "Arena of the Catalogue", "player_count": 2},
    ]
    assert "Hidden Thing" not in json.dumps(body)


def _game(gid: str, name: str) -> dict[str, Any]:
    return {
        "id": gid,
        "name": name,
        "status": "active",
        "discord": {"application_ids": [], "name_aliases": [name]},
    }


async def test_listed_counts_the_people_past_screens_games_once_each(env: Env) -> None:
    # #1386: Screen lists the first `listed` games and shows everyone playing another as one row.
    # A person playing two of those games is one person, not two.
    four = [
        _game("g_arena", "Demo Arena"),
        _game("g_racer", "Space Racer"),
        _game("g_zquest", "Alpha Quest"),
        _game("g_extra", "Extra Game"),
    ]

    async def games(tenant: str) -> Catalogue:
        return Catalogue(four)

    env.deps.catalogue = games
    await serving(env)
    live = GuildLive("ev-a")
    await live.load(env.keys)
    for uid, names in (
        ("1", ["Demo Arena"]),
        ("2", ["Demo Arena"]),
        ("3", ["Demo Arena", "Space Racer"]),
        ("4", ["Space Racer"]),
        ("5", ["Alpha Quest"]),
        ("6", ["Alpha Quest", "Extra Game"]),
    ):
        live.activities.playing.set(uid, json.dumps([[None, n] for n in names]))
    await live.flush(env.keys, NOW)

    async def past(listed: str) -> Any:
        async with env.client("bot:8080") as c:
            r = await c.get(
                f"/internal/bot/presence/playing?tenant_id=ev-a&listed={listed}", headers=screen()
            )
        assert r.status_code == 200
        return r.json()["others_players"]

    # Past the first game: 3, 4, 5 and 6, though the three games hold five players.
    assert await past("1") == 4
    # Space Racer and Alpha Quest tie at 2: the cut goes by key as Screen's does (g_racer first,
    # though "Alpha Quest" sorts first by name), leaving Alpha Quest and Extra Game: 5 and 6.
    assert await past("2") == 2
    assert await past("4") == 0
    # Without `listed`, no count: the answer is as before.
    assert "others_players" not in (await get(env, "playing")).json()


@pytest.mark.parametrize("listed", ["-1", "x", "1.5", "²", "101"])
async def test_listed_must_be_a_small_whole_number(env: Env, listed: str) -> None:
    await serving(env)
    async with env.client("bot:8080") as c:
        r = await c.get(
            f"/internal/bot/presence/playing?tenant_id=ev-a&listed={listed}", headers=screen()
        )
    assert r.status_code == 400
    assert r.json()["error"]["code"] == "invalid_request"


async def test_voice_lists_the_public_rooms_busiest_first(env: Env) -> None:
    await serving(env)
    body = (await get(env, "voice")).json()
    assert body == {
        "available": True,
        "as_of": "2026-11-27T10:00:00Z",
        "channels": [
            {"channel_id": "v1", "name": "Lobby", "member_count": 2},
            {"channel_id": "v2", "name": "Match 3 · Team A", "member_count": 1},
        ],
    }


@pytest.mark.parametrize(("path", "flag"), [("playing", "bot.presence"), ("voice", "bot.voice")])
async def test_a_feed_flag_off_is_not_available(env: Env, path: str, flag: str) -> None:
    await serving(env)
    env.contexts["ev-a"]["flags"][flag] = False
    body = (await get(env, path)).json()
    key = "games" if path == "playing" else "channels"
    assert body == {"available": False, "as_of": None, key: []}


@pytest.mark.parametrize("path", ["playing", "voice"])
async def test_no_guild_bound_is_not_available(env: Env, path: str) -> None:
    env.contexts["ev-a"]["flags"] = dict(FLAGS)
    body = (await get(env, path)).json()
    assert body["available"] is False and body["as_of"] is None


@pytest.mark.parametrize("status", ["connecting", "paused", "failed"])
async def test_a_client_not_ready_is_not_available(env: Env, status: str) -> None:
    await serving(env, status=status)
    assert (await get(env, "voice")).json()["available"] is False


async def test_a_status_nobody_refreshes_is_not_available(env: Env) -> None:
    await serving(env)
    env.keys.now_ms += int(timedelta(minutes=2).total_seconds() * 1000)
    assert (await get(env, "playing")).json()["available"] is False


async def test_an_archived_event_is_not_available(env: Env) -> None:
    await serving(env)
    env.contexts["ev-a"]["status"] = "archived"
    assert (await get(env, "playing")).json()["available"] is False


async def test_only_the_screen_module_may_read(env: Env) -> None:
    await serving(env)
    assert (await get(env, "playing", module="moments")).status_code == 403
    async with env.client("bot:8080") as c:
        r = await c.get("/internal/bot/presence/voice?tenant_id=ev-a")
    assert r.status_code == 401


async def test_an_unknown_event_is_not_found(env: Env) -> None:
    assert (await get(env, "voice", tenant="ev-zz")).status_code == 404


async def named(env: Env, nicks: dict[str, str | None]) -> None:
    """The members' names as the members feed brings them (#1494): `None` is a member whose
    nick, display name and username are all blank, so they are counted and never named."""
    live = GuildLive("ev-a")
    await live.load(env.keys)
    for uid, nick in nicks.items():
        user = {"id": uid, "username": "" if nick is None else f"user{uid}"}
        live.apply("GUILD_MEMBER_UPDATE", {"user": user, "nick": nick})
    await live.flush(env.keys, NOW)


async def test_playing_names_everyone_playing_by_their_nick(env: Env, catalogue: None) -> None:
    # #1494 (0034): a nick is public, signed in to the platform or not; a bot is named nowhere.
    await serving(env)
    await named(env, {"1": "Pike", "2": "juno", "3": None, "9": "DemoBot"})
    body = (await get(env, "playing")).json()
    assert body["games"] == [
        # Sorted without case; the arena's two players, each once.
        {"game_id": "g_arena", "name": "Demo Arena", "player_count": 2, "names": ["juno", "Pike"]},
        # A player with no name to show is counted, not named: no `names` then.
        {"game_id": "g_racer", "name": "Space Racer", "player_count": 1},
    ]
    assert "DemoBot" not in json.dumps(body)


async def test_a_long_or_changed_nick_reads_as_discord_has_it_now(
    env: Env, catalogue: None
) -> None:
    await serving(env)
    await named(env, {"1": "x" * 40, "2": "Juno"})
    await named(env, {"2": "Juno the Second"})
    arena = (await get(env, "playing")).json()["games"][0]
    # Discord's nicks are at most 32 characters; nothing longer is taken from an event.
    assert arena["names"] == ["Juno the Second", "x" * 32]


async def public(env: Env, query: str = "", headers: dict[str, str] | None = None) -> Any:
    async with env.client() as c:
        return await c.get(f"/api/bot/presence/playing{query}", headers=headers or {})


async def test_a_member_reads_who_plays_by_game(env: Env, catalogue: None) -> None:
    await serving(env)
    await named(env, {"1": "Pike", "2": "Juno", "3": "Kestrel"})
    r = await public(env, headers=env.rights.sign_in("u_member"))
    assert r.status_code == 200
    assert r.json() == {
        "available": True,
        "as_of": "2026-11-27T10:00:00Z",
        "games": [
            {
                "game_id": "g_arena",
                "name": "Demo Arena",
                "player_count": 2,
                "players": [],
                "names": ["Juno", "Pike"],
            },
            {
                "game_id": "g_racer",
                "name": "Space Racer",
                "player_count": 1,
                "players": [],
                "names": ["Kestrel"],
            },
        ],
    }
    one = await public(env, "?game_id=g_racer", headers=env.rights.sign_in("u_member"))
    assert [g["game_id"] for g in one.json()["games"]] == ["g_racer"]


async def test_a_detected_game_is_read_by_its_catalogue_id(env: Env) -> None:
    # Before the bot holds the list, a game Discord detected is `g_<application id>`, the id the
    # games module gives it (contracts/games.md, The catalogue), so the hub's game page finds it.
    await serving(env)
    await named(env, {"1": "Pike"})
    r = await public(env, "?game_id=g_700", headers=env.rights.sign_in("u_member"))
    assert r.json()["games"] == [
        {
            "game_id": "g_700",
            "name": "Demo Arena",
            "player_count": 2,
            "players": [],
            "names": ["Pike"],
        }
    ]


async def test_a_guest_reads_nobody_and_an_unready_feed_is_not_available(
    env: Env, catalogue: None
) -> None:
    await serving(env)
    r = await public(env)
    assert r.status_code == 401
    assert r.json()["error"]["code"] == "not_signed_in"
    env.contexts["ev-a"]["flags"]["bot.presence"] = False
    off = await public(env, headers=env.rights.sign_in("u_member"))
    assert off.json() == {"available": False, "as_of": None, "games": []}
