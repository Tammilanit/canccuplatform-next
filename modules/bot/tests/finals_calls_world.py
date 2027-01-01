"""The players of a mini tourney on Discord, for the personal match messages (#1733): every
player of a built season has a made-up Discord account, the first of each team an account here
too (through Notify), the others only Discord (the bot's own message); all share the event's
guild unless a test closes someone's DMs. A clock the test moves, and the run of show's quiet
hours."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from conftest import NOW, Env
from finals_world import World, played, world
from lanstage_kit.testing.discord.model import FakeUser

from lanstage_bot import finals_calls

READY = "bot.finals.match_ready"


def discord_of(team: int | str, i: int) -> str:
    """A made-up Discord id (19 digits, apart from the fake's own) of the team's i-th player."""
    return f"2000000000000000{int(team):02d}{i}"


def user_of(team: int | str, i: int) -> str:
    return f"u_{int(team)}{'abc'[i]}"


def players_of(raw: dict[str, Any]) -> list[dict[str, Any]]:
    """The app's players read for the season as it stands: each team's players, in order."""
    return [
        {"discord_user_id": account(name), "name": name, "team_id": str(t["id"])}
        for t in raw["teams"]
        for name in t["players"]
    ]


def account(name: str) -> str:
    """The Discord id of a built season's player by name (`P7b`): it follows them to a new
    team."""
    return discord_of(int(name[1:-1]), "abc".index(name[-1]))


def swapped(raw: dict[str, Any], a: tuple[int, int], b: tuple[int, int]) -> dict[str, Any]:
    """The game master swapped two players between teams (team id, index in the team)."""
    teams = {t["id"]: t for t in raw["teams"]}
    ta, tb = teams[a[0]]["players"], teams[b[0]]["players"]
    ta[a[1]], tb[b[1]] = tb[b[1]], ta[a[1]]
    return raw


class Clock:
    def __init__(self) -> None:
        self.at = NOW

    def __call__(self) -> datetime:
        return self.at

    def move(self, **delta: float) -> None:
        self.at += timedelta(**delta)


class Agenda:
    """The run of show: `items` as the agenda's internal read answers them; None: down."""

    def __init__(self) -> None:
        self.items_: list[dict[str, Any]] | None = []

    async def items(self, tenant: str) -> list[dict[str, Any]] | None:
        return self.items_

    def quiet(self, start: datetime, end: datetime) -> None:
        self.items_ = [
            {
                "id": "it_night",
                "title": "Night",
                "kind": "quiet_hours",
                "status": "scheduled",
                "visibility": "public",
                "starts_at": start.isoformat().replace("+00:00", "Z"),
                "ends_at": end.isoformat().replace("+00:00", "Z"),
            }
        ]


class Calls:
    """A World with players, a clock and the run of show; what each person was told."""

    def __init__(self, w: World, clock: Clock, agenda: Agenda) -> None:
        self.w, self.clock, self.agenda = w, clock, agenda
        self.env: Env = w.env

    async def step(self, raw: dict[str, Any] | None = None, *, players: bool = True) -> None:
        if raw is not None:
            self.w.app.players = players_of(raw) if players else None
        await self.w.step(raw)

    def notified(self) -> list[tuple[str, str]]:
        """(user id, match id) of each `bot.finals.match_ready`, in order."""
        return [
            (e["data"]["user_id"], e["data"]["match"]["id"])
            for e in self.env.events("ev-a")
            if e["type"] == READY
        ]

    def dms(self, team: int, i: int) -> list[dict[str, Any]]:
        return self.env.discord.dms(discord_of(team, i))

    def titles(self, raw: dict[str, Any]) -> dict[str, list[str]]:
        """Each player's messages by name, in order: through Notify (its title, in the words the
        bot registered) or by the bot's own Discord message (its title)."""
        by_user = {user_of(t["id"], 0): t["players"][0] for t in raw["teams"]}
        out: dict[str, list[str]] = {}
        for e in self.env.events("ev-a"):
            if e["type"] == READY:
                title, _ = finals_calls.words(e["data"], "en")
                out.setdefault(by_user[e["data"]["user_id"]], []).append(title)
        for t in raw["teams"]:
            for i, name in enumerate(t["players"]):
                for dm in self.dms(t["id"], i):
                    out.setdefault(name, []).append(dm["embeds"][0]["title"])
        return out


async def calls_world(env: Env, *, command: bool = True) -> Calls:
    """Connected and bound; everybody of the built seasons' 12 teams in the guild, the first
    player of each team with an account here."""
    w = await world(env, command=command)
    clock, agenda = Clock(), Agenda()
    env.deps.now = clock
    env.deps.agenda = agenda
    guild = next(iter(env.discord.guilds))
    for team in range(1, 13):
        for i in range(3):
            uid = discord_of(team, i)
            env.discord.users[uid] = FakeUser(uid, f"player{team}{i}")
            env.discord.add_member(guild, uid)
        env.users.discord_ids[user_of(team, 0)] = discord_of(team, 0)
    return Calls(w, clock, agenda)


def start(fmt: str = "eight") -> dict[str, Any]:
    """`fmt`'s season just started: round 1's matches open."""
    return played(fmt, 0)


__all__ = ["played", "start"]
