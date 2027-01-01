"""The Finals channel posts (contracts/bot.md, Finals posts): a new season, started, champions and
cancelled, in the `finals` channel, only while the `/finals` switch is on; no link, ending with
`/finals`; once, whatever the restarts, containers and outages.

The legacy watcher's posting tests (canccubot `12f2b03:tests/bot/test_tourney_watcher.py`) ported
as equivalence tests; the PR body's table maps each of them."""

from __future__ import annotations

import asyncio
import json
from datetime import timedelta
from typing import Any

import httpx
import pytest
from conftest import NOW, Env
from finals_world import World, played, signup, world
from test_guild import slow_discord

from lanstage_bot import finals_posts, finals_reader

OPEN_END = "Use `/finals` to sign up or open the tourney page."
PAGE_END = "Use `/finals` to open the tourney page."


@pytest.fixture
async def w(env: Env) -> World:
    return await world(env)


def texts(w: World) -> list[str]:
    return [p["content"] for p in w.posts()]


async def test_a_new_season_is_posted_once_with_no_link(w: World) -> None:
    # legacy: test_new_season_posts_once
    await w.step(signup(5, name="Spring Cup"))
    await w.step()
    await w.step()
    [text] = texts(w)
    assert text == (
        "**A new Finals mini tourney is open for sign-up: Spring Cup**\n"
        f"Format: 8 teams of 3\n{OPEN_END}"
    )
    assert "http" not in text


async def test_the_start_is_posted_once_and_survives_a_restart(w: World) -> None:
    # legacy: test_start_posts_once_and_survives_restart
    await w.step(signup(24, name="Spring Cup"))
    await w.step(played("eight", 0, name="Spring Cup"))
    await w.step()
    w.env.deps.finals = w.app.client()  # a restart: a new client, the same database
    await w.step()
    assert texts(w)[1:] == [
        f"**The Finals mini tourney is starting: Spring Cup**\nJoin your lobbies now!\n{PAGE_END}"
    ]


async def test_the_champions_are_posted_with_their_players(w: World) -> None:
    # legacy: test_champion_posts_players
    await w.step(played("eight", 6))
    await w.step(played("eight", 7))
    await w.step()
    champions = [t for t in texts(w) if "Champions" in t]
    assert champions == [
        f"**Frost Open is finished!**\nChampions: **Team 1** (P1a, P1b, P1c)\n{PAGE_END}"
    ]


async def test_a_cancelled_season_is_posted(w: World) -> None:
    await w.step(played("eight", 2))
    await w.step(played("eight", 0, state="cancelled") | {"matches": []})
    assert texts(w)[-1] == f"**Frost Open was cancelled**\n{PAGE_END}"


async def test_nothing_is_posted_twice_after_a_restart(w: World) -> None:
    # legacy: test_no_repost_after_restart
    await w.step(played("eight", 7))
    w.env.deps.finals = w.app.client()
    await w.step()
    await w.step(signup(3, name="Summer Cup") | {"season": {**signup(3)["season"], "id": 5}})
    w.env.deps.finals = w.app.client()
    await w.step()
    assert len(texts(w)) == 2  # the champions, then the new season


async def test_a_season_first_seen_finished_is_not_posted_as_starting(w: World) -> None:
    await w.step(played("eight", 7))  # started and finished while the app was away
    assert [t.splitlines()[0] for t in texts(w)] == ["**Frost Open is finished!**"]


async def test_a_new_connection_posts_nothing_old(env: Env) -> None:
    # legacy: test_first_sight_does_not_announce_existing, test_old_state_file_seeds_running_seasons
    w = await world(env)
    await env.sql("ev-a", "DELETE FROM bot_finals_state")
    await w.step(played("eight", 3))
    assert texts(w) == []


async def test_the_app_away_posts_each_news_once_when_it_is_back(w: World) -> None:
    # legacy: test_fetch_failure_raises_and_recovers
    w.app.down = True
    await w.step()
    w.app.down = False
    await w.step(signup(3, name="Back"))
    assert len(texts(w)) == 1
    w.app.down = True
    for _ in range(120):  # an hour of reads every 30 s while the app is away
        await w.step()
    w.app.down = False
    await w.step()
    await w.step(played("eight", 0, name="Back"))
    assert len(texts(w)) == 2


async def test_an_individual_season_has_the_same_post(w: World) -> None:
    # legacy: test_individual_mode_has_same_post
    await w.step(signup(5))
    [text] = texts(w)
    assert "individual" not in text.lower() and "Registration" not in text


async def test_every_post_points_to_finals_with_no_link_and_no_button(w: World) -> None:
    # legacy: test_all_announcements_point_to_finals_without_links, test_cog_post_sends_no_view
    await w.step(signup(24))
    for games in (0, 3, 7):
        await w.step(played("eight", games))
    assert len(w.posts()) == 3
    for post in w.posts():
        assert "http" not in post["content"] and "#d=" not in post["content"]
        assert "components" not in post and "embeds" not in post
        assert post["allowed_mentions"] == {"parse": []}
    assert [t.splitlines()[-1] for t in texts(w)] == [OPEN_END, PAGE_END, PAGE_END]


async def test_a_hostile_season_name_pings_nobody_and_links_nowhere(w: World) -> None:
    # legacy: test_cog_post_hostile_season_no_pings_no_foreign_links
    name = "@everyone <@123> <@&456> https://evil.example/x ok"
    hostile = played("eight", 7, name=name)
    hostile["teams"][0]["name"] = "<@&456> https://a.example.test/x"
    await w.step(signup(5, name=name))
    await w.step(hostile)
    assert len(w.posts()) == 2
    for post in w.posts():
        assert post["allowed_mentions"] == {"parse": []}
        assert "evil.example" not in post["content"] and "https://" not in post["content"]


async def test_the_switch_off_posts_nothing_but_the_news_is_told(env: Env) -> None:
    w = await world(env, command=False)
    await w.step(signup(5))
    await w.step(played("eight", 0))
    assert w.posts() == []
    assert w.told() == ["signup_opened", "teams_drawn", "round_started"]
    w.settings.values["finals_command"] = True
    await w.step()
    assert w.posts() == []  # turned on later: what was told before is not posted


async def test_admin_away_holds_the_posts_until_the_switch_is_known(w: World) -> None:
    w.settings.down = True
    await w.step(signup(5))
    assert w.posts() == []
    w.settings.down = False
    await w.step()
    assert len(w.posts()) == 1


async def test_no_finals_channel_posts_nowhere(w: World) -> None:
    await w.env.sql("ev-a", "DELETE FROM bot_purposes WHERE purpose = 'finals'")
    await w.step(signup(5))
    assert w.posts() == []
    await w.env.sql(
        "ev-a",
        "INSERT INTO bot_purposes (purpose, target_id, updated_at) VALUES ('finals', $1, $2)",
        w.finals,
        NOW,
    )
    await w.step()
    assert w.posts() == []  # dropped, not held: an old post is no news


async def test_discord_refusing_for_a_while_posts_once_later(w: World) -> None:
    # legacy: test_failed_push_retries_and_does_not_block_post (its post half)
    real = w.env.deps.discord.as_bot
    calls = 0

    async def busy(*args: Any, **kw: Any) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 1:
            return httpx.Response(503, json={})
        return await real(*args, **kw)

    w.env.deps.discord.as_bot = busy  # type: ignore[method-assign]
    await w.step(signup(5))
    assert w.posts() == []
    await w.step()
    await w.step()
    assert len(w.posts()) == 1
    assert w.posts()[0]["nonce"] and w.posts()[0]["enforce_nonce"] is True


async def test_two_containers_post_once(w: World) -> None:
    slow_discord(w.env)
    await finals_reader.read(w.env.deps, "ev-a")
    w.app.answer = signup(5)
    await finals_reader.read(w.env.deps, "ev-a")
    await asyncio.gather(*(finals_posts.send(w.env.deps, "ev-a") for _ in range(3)))
    assert len(w.posts()) == 1


async def test_a_post_left_claimed_by_a_dead_container_goes_after_its_claim(w: World) -> None:
    await finals_reader.read(w.env.deps, "ev-a")
    w.app.answer = signup(5)
    await finals_reader.read(w.env.deps, "ev-a")
    await w.env.sql(
        "ev-a", "UPDATE bot_finals_posts SET claimed_until = $1", NOW + timedelta(minutes=1)
    )
    await finals_posts.send(w.env.deps, "ev-a")
    assert w.posts() == []
    w.env.deps.now = lambda: NOW + timedelta(minutes=2)
    await finals_posts.send(w.env.deps, "ev-a")
    assert len(w.posts()) == 1


async def test_finnish_posts_in_a_finnish_event(w: World) -> None:
    w.env.deps.event_settings.values["language"] = "fi"
    await w.step(signup(5, name="Kevätkisa"))
    [text] = texts(w)
    assert text.startswith("**Uusi Finals-miniturnaus on auki ilmoittautumiselle: Kevätkisa**")
    assert text.endswith("`/finals`")
    assert json.dumps(text).count("http") == 0
