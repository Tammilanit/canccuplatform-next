"""The `tournament` topic as the tournament module registers it (contracts/notify.md; D11,
#948): Notify takes the registration, the reopening and the last call reach the event part, the
last call also those who asked to be reminded, and the urgent "where to go" follows each player's
channels: an explicit `discord_dm: false` holds its DM back, and a player without push gets the
DM fallback."""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

from conftest import Env
from test_dm import DISCORD, bound, choose, dms
from topics import CONTRACT

from lanstage_notify import engine, registry

NOW = datetime(2026, 11, 21, 16, 0, tzinfo=UTC)
HELSINKI = ZoneInfo("Europe/Helsinki")
SESSION = {
    "id": "ts_1",
    "name": "Demo Game 5v5",
    "starts_at": "2026-11-21T17:00:00Z",
    "registration_closes_at": "2026-11-21T16:30:00Z",
}


def tournament() -> dict[str, Any]:
    text = CONTRACT.read_text()
    block = re.search(r"The `tournament` registration in full.*?```json\n(.*?)```", text, re.S)
    assert block is not None
    value: dict[str, Any] = json.loads(block.group(1))
    return value


def made(type_: str, data: dict[str, Any], id_: str = "e1") -> list[engine.Candidate]:
    reg = registry.validate("tournament", tournament())
    envelope = {"id": id_, "type": type_, "tenant": "demo", "data": data}
    out: list[engine.Candidate] = []
    for t in reg["triggers"]:
        out += engine.evaluate("tournament", t, ["push", "discord_dm"], {}, envelope, NOW, HELSINKI)
    return out


def where(user: str, team: str | None = "Team 2") -> dict[str, Any]:
    return {
        "session": SESSION,
        "reason": "announce",
        "match_id": None,
        "user_ids": [user],
        "person": {"user_id": user, "discord_user_id": None, "name": user},
        "team": team,
        "room": {"room_key": "team:tm_2", "name": "Team 2"},
    }


def test_notify_takes_the_registration() -> None:
    reg = registry.validate("tournament", tournament())
    assert reg["owner"] == "tournament"


def test_the_reopening_and_the_last_call() -> None:
    [c] = made("tournament.registration.reopened", {"session": SESSION, "until": NOW.isoformat()})
    assert (c.part, c.audience, c.title, c.body) == (
        "event",
        "public",
        "Sign-up reopened: Demo Game 5v5",
        "Open until 18:00",
    )
    data = {"session": SESSION, "closes_at": "2026-11-21T16:30:00Z", "user_ids": ["u_a"]}
    event, personal = made("tournament.registration.last_call", data)
    assert (event.part, personal.part, personal.user_ids) == ("event", "personal", ("u_a",))
    # One of each: the two triggers do not share a dedupe key.
    assert event.dedupe_key != personal.dedupe_key
    assert personal.body == "You asked to be reminded: sign-up closes at 18:30"


def test_where_to_go_is_urgent_with_the_team_and_room() -> None:
    [team] = made("tournament.player.where_to_go", where("u_a"))
    assert (team.urgent, team.user_ids, team.title, team.body, team.url) == (
        True,
        ("u_a",),
        "Go to Team 2 now",
        "Demo Game 5v5: you play for Team 2",
        "/notify/play",
    )
    [solo] = made("tournament.player.where_to_go", where("u_a", team=None))
    assert solo.body == "Demo Game 5v5 is starting: join the room"


def test_where_to_go_without_a_room_names_none() -> None:
    # The bot may know no room for the key (contracts/bot.md): the text then names none.
    [team] = made("tournament.player.where_to_go", {**where("u_a"), "room": None})
    assert (team.urgent, team.title, team.body) == (
        True,
        "Your match is called: join your team's room",
        "Demo Game 5v5: you play for Team 2",
    )
    [solo] = made("tournament.player.where_to_go", {**where("u_a", team=None), "room": None})
    assert (solo.title, solo.body) == (
        "Your match is called: join the room",
        "Demo Game 5v5 is starting",
    )


async def test_where_to_go_follows_each_players_channels(env: Env) -> None:
    env.users.discord.update({"u_a": DISCORD, "u_b": "2", "u_c": "3"})
    await env.register(tournament())
    await bound(env)
    # u_a turned the topic's DMs off; u_b has no phone; u_c has push.
    await choose(env, "u_a", {"channels": {"tournament": {"personal": {"discord_dm": False}}}})
    await env.subscribe("c1", env.rights.sign_in("u_c"), {"tournament": {"personal": True}})
    for n, user in enumerate(["u_a", "u_b", "u_c"]):
        await env.emit("ev-a", "tournament.player.where_to_go", where(user), id=f"where-{n}")
    assert [(d["user_id"], d["reason"], d["urgent"]) for d in dms(env)] == [
        ("u_b", "fallback", True)
    ]
    assert len(env.push.to("c1")) == 1


async def test_the_last_call_reaches_a_reminded_member_through_both_parts(env: Env) -> None:
    """The contract's two triggers, both sent (contracts/notify.md, `tournament`): a personal copy
    covers the event-wide one only for an entity-scoped part's followers (#1556), not here."""
    await env.register(tournament())
    # The event part's push is off by default: this member turned it on, on the phone too.
    await choose(env, "u_a", {"channels": {"tournament": {"event": {"push": True}}}})
    prefs = {"tournament": {"event": True, "personal": True}}
    assert (await env.subscribe("a1", env.rights.sign_in("u_a"), prefs)).is_success
    data = {"session": SESSION, "closes_at": "2026-11-21T16:30:00Z", "user_ids": ["u_a"]}
    await env.emit("ev-a", "tournament.registration.last_call", data, id="lc1")
    assert len(env.push.to("a1")) == 2
    async with env.client() as c:
        r = await c.get("/api/notify/inbox", headers=env.rights.sign_in("u_a"))
    parts = sorted(n["part"] for n in r.json()["notifications"])
    assert parts == ["event", "personal"]


def called(side: Any, place: Any, number: Any, label: str = "Round 2 · 1") -> engine.Candidate:
    """The called match's notification as Notify sends it: the first trigger that makes one takes
    the event's key, so the spot's own trigger comes before the English label's
    (contracts/notify.md, Dedupe)."""
    match = {"id": "m1", "label": label, "round_side": side, "round_place": place}
    data = {"session": SESSION, "match": {**match, "match_number": number}, "user_ids": ["u_a"]}
    made_ = made("tournament.match.called", data)
    assert {c.dedupe_key for c in made_} == {made_[0].dedupe_key}
    return made_[0]


def test_a_called_match_names_its_spot_in_finnish() -> None:
    """#1648: the Finnish push names the match's spot from its parts, as the screens word it; the
    English keeps the matches module's label."""
    cases = [
        (("heat", None, None), "Erä"),
        (("third", "final", None), "Pronssiottelu"),
        (("final", "final", None), "Suurfinaali"),
        (("final", "second", None), "Uusintafinaali"),
        (("single", "final", None), "Finaali"),
        (("single", "semi-final", 2), "Välierä · Ottelu 2"),
        (("single", 1, 3), "Kierros 1 · Ottelu 3"),
        (("single", 2, None), "Kierros 2"),
        (("upper", "final", None), "Yläkaavion finaali"),
        (("upper", "semi-final", 1), "Yläkaavion välierä · Ottelu 1"),
        (("upper", 1, 4), "Yläkaavion kierros 1 · Ottelu 4"),
        (("lower", "final", None), "Alakaavion finaali"),
        (("lower", 3, 2), "Alakaavion kierros 3 · Ottelu 2"),
    ]
    for parts, spot in cases:
        c = called(*parts)
        assert c.translations["fi"]["title"] == f"Ottelusi kutsutaan: {spot}", parts
        assert c.title == "Your match is called: Round 2 · 1"
        assert c.translations["fi"]["body"] == "Demo Game 5v5: liity puhekanavallesi nyt"
        assert c.urgent


def test_a_called_match_without_its_spot_keeps_the_label() -> None:
    # A match the run's format does not know has no parts (contracts/tournament.md): its label.
    for parts in [(None, None, None), ("lower", "semi-final", None), ("third", "final", 2)]:
        c = called(*parts, label="Round 9")
        assert c.translations["fi"]["title"] == "Ottelusi kutsutaan: Round 9", parts
