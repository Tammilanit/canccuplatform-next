"""Who plays, by nick (#1494; contracts/bot.md, Who plays what): the screens' module read and the
members' `GET /api/bot/presence/playing` name everyone playing as the event's Discord shows them,
signed in to the platform or not; never a Discord id."""

from __future__ import annotations

import json
from typing import Any

from conftest import NOW, Env
from test_presence_paths import catalogue, get, serving

from lanstage_bot.live import GuildLive

__all__ = ["catalogue"]  # the fixture, used by name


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
