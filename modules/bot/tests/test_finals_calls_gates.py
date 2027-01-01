"""When a Finals match message waits or does not go (#1733; contracts/bot.md, Finals match
messages): quiet hours hold it, a match decided meanwhile drops it, the app away holds it, only
while the `/finals` switch is on, nothing old for a newly connected app, and an app without the
players read sends nothing and says so on the Finals tab."""

from __future__ import annotations

from datetime import timedelta

from conftest import Env
from finals_calls_world import calls_world, played, start, user_of
from finals_fake import KEY
from finals_world import PATH


def players_reads(c: object) -> int:
    seen = c.w.app.seen  # type: ignore[attr-defined]
    return sum(1 for r in seen if r.url.path.endswith("/players"))


async def test_quiet_hours_hold_it_and_a_match_decided_meanwhile_drops_it(env: Env) -> None:
    c = await calls_world(env)
    c.agenda.quiet(c.clock.at - timedelta(hours=1), c.clock.at + timedelta(hours=2))
    await c.step(start())
    assert c.dms(1, 1) == [] and c.notified() == []
    c.clock.move(minutes=30)
    await c.step(played("eight", 1))  # match 1 decided during quiet hours
    c.clock.move(hours=2)  # quiet hours over
    await c.w.step()
    assert c.dms(1, 1) == [] and c.dms(2, 2) == []  # match 1: no longer news
    assert len(c.dms(5, 1)) == 1  # match 2 still open: it goes now
    assert [m for _, m in c.notified()] == ["2"] * 4


async def test_the_app_away_two_hours_sends_nothing_about_a_match_that_is_over(env: Env) -> None:
    c = await calls_world(env)
    c.agenda.quiet(c.clock.at - timedelta(minutes=5), c.clock.at + timedelta(minutes=30))
    await c.step(start())  # written, held by quiet hours
    c.w.app.down = True
    for _ in range(8):  # two hours of the app not answering, quiet hours over meanwhile
        c.clock.move(minutes=15)
        await c.w.step()
    assert c.dms(1, 1) == [] and c.notified() == []
    c.w.app.down = False
    await c.step(played("eight", 2))  # back: round 1 is over, round 2 open
    titles = c.titles(played("eight", 0))
    assert "P1b" not in titles and "P5b" not in titles  # round 1 only: never told
    assert titles["P2b"] == ["Your match is ready: Round 2, match 1"]


async def test_only_while_the_finals_switch_is_on(env: Env) -> None:
    c = await calls_world(env, command=False)
    await c.step(start())
    assert c.dms(1, 1) == [] and c.notified() == [] and players_reads(c) == 0
    c.w.settings.values["finals_command"] = True
    await c.w.step()  # on: the open matches are still news
    assert len(c.dms(1, 1)) == 1 and len(c.notified()) == 8
    c.w.settings.values["finals_command"] = False
    await c.step(played("eight", 2))
    c.w.settings.values["finals_command"] = True
    c.agenda.quiet(c.clock.at, c.clock.at + timedelta(hours=1))
    await c.step(played("eight", 2))  # round 2 written, held by quiet hours
    c.w.settings.values["finals_command"] = False  # off before it goes: it never goes
    c.agenda.items_ = []
    await c.w.step()
    assert len(c.dms(2, 1)) == 1  # round 1's only


async def test_admin_away_holds_it_until_the_switch_can_be_read(env: Env) -> None:
    c = await calls_world(env)
    c.agenda.quiet(c.clock.at, c.clock.at + timedelta(minutes=10))
    await c.step(start())
    c.agenda.items_ = []
    c.w.settings.down = True
    await c.w.step()
    assert c.dms(1, 1) == []
    c.w.settings.down = False
    c.clock.move(minutes=2)
    await c.w.step()
    assert len(c.dms(1, 1)) == 1


async def test_the_tenants_module_away_tries_again_a_minute_later(env: Env) -> None:
    c = await calls_world(env)
    env.users.down = True
    await c.step(start())
    assert c.notified() == [] and len(c.dms(1, 1)) == 0
    env.users.down = False
    await c.w.step()  # not yet: a minute between tries
    assert c.notified() == []
    c.clock.move(minutes=1)
    await c.w.step()
    assert len(c.notified()) == 8 and len(c.dms(1, 1)) == 1


async def test_an_app_without_the_players_read_sends_nothing_and_the_tab_says_so(
    env: Env,
) -> None:
    c = await calls_world(env)
    await c.step(start(), players=False)
    assert c.notified() == [] and c.dms(1, 1) == [] and "cancelled" not in c.w.told()
    async with env.client() as client:
        r = await client.get(PATH, headers=env.rights.sign_in("u_lead", "bot.settings.read"))
    assert r.json()["players"] == "missing"
    reads = players_reads(c)
    await c.w.step()  # not asked again at every read
    assert players_reads(c) == reads
    c.clock.move(minutes=11)
    c.w.app.players = []
    await c.w.step()
    async with env.client() as client:
        r = await client.get(PATH, headers=env.rights.sign_in("u_lead", "bot.settings.read"))
    assert r.json()["players"] == "ok"


async def test_the_players_are_read_again_only_when_the_ready_matches_change(env: Env) -> None:
    c = await calls_world(env)
    await c.step(start())
    await c.w.step()
    await c.w.step()
    assert players_reads(c) == 1
    await c.step(played("eight", 1))
    assert players_reads(c) == 2


async def test_a_newly_connected_app_tells_nothing_of_the_matches_already_open(env: Env) -> None:
    c = await calls_world(env)
    c.w.app.answer = played("eight", 2)
    c.w.app.players = []
    async with env.client() as client:  # another app: its first read tells nothing old
        lead = env.rights.sign_in("u_lead", "bot.settings.write")
        r = await client.put(
            PATH, json={"address": "https://other.example.org", "key": KEY}, headers=lead
        )
    assert r.status_code == 200, r.text
    await c.step(played("eight", 2))
    assert c.notified() == [] and c.dms(2, 1) == []
    await c.step(played("eight", 4))  # the semifinal is news
    assert [m for _, m in c.notified()] == ["5"] * 4


async def test_the_rows_of_an_old_season_go_with_the_next_season(env: Env) -> None:
    c = await calls_world(env)
    await c.step(start())
    raw = start()
    raw["season"]["id"] = 5
    await c.step(raw)
    async with env.db.tenant("ev-a") as conn:
        seasons = await conn.fetch("SELECT DISTINCT season_id FROM bot_finals_calls")
    assert [r["season_id"] for r in seasons] == ["5"]
    # Season 5's matches have the same ids in this made-up answer: the keys are new ones.
    assert len(c.notified()) == 16 and c.notified().count((user_of(1, 0), "1")) == 2


async def test_a_held_message_asks_the_players_again_and_waits_while_they_do_not_answer(
    env: Env,
) -> None:
    c = await calls_world(env)
    c.agenda.quiet(c.clock.at, c.clock.at + timedelta(minutes=30))
    await c.step(start())  # held: no team is kept with it
    reads = players_reads(c)
    c.clock.move(minutes=31)
    players, c.w.app.players = c.w.app.players, None  # the players read answers 404 now
    await c.w.step()
    assert c.dms(1, 1) == [] and c.notified() == []
    assert players_reads(c) == reads + 1  # asked once in the call, not once per message
    c.w.app.players = players
    c.clock.move(minutes=1)
    await c.w.step()
    assert len(c.dms(1, 1)) == 1 and len(c.notified()) == 8
