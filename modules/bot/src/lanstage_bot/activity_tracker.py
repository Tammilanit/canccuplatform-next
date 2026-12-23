"""Players per "playing" activity: a port of the legacy `game_detector`'s count, which grouped
members' playing activities by their cleaned name and took the application id most of them
carried. The legacy title-cased the name ("Osu!"); here the group's key ignores case and spacing
and the spelling most players carry is shown. Who plays is kept only as a Discord id in the live
state; the counts name nobody (D7). A player's nick is kept beside it while they play, for the
lists that name who plays (#1494; contracts/bot.md, Who plays what). Matching to the games
catalogue is the games module's for surges (contracts/games.md, Surges) and `catalogue.py`'s
for the stats."""

from __future__ import annotations

import json
from collections import Counter
from typing import Any

from .presence_tracker import is_bot, user_id
from .tracked import Tracked

PLAYING = 0
NAME_MAX = 128
NICK_MAX = 32
"""Discord's longest nick, display name and username: nothing longer is taken from a gateway."""


def clean(name: str) -> str:
    return " ".join(name.split())[:NAME_MAX]


def display_name(member: dict[str, Any]) -> str | None:
    """A member as the event's Discord shows them: the server nick, else the display name, else
    the username (as payloads.py names a command's caller); `None` when all are blank."""
    user = member.get("user")
    user = user if isinstance(user, dict) else {}
    for raw in (member.get("nick"), user.get("global_name"), user.get("username")):
        shown = " ".join(str(raw or "").split())[:NICK_MAX]
        if shown:
            return shown
    return None


def majority(values: list[Any]) -> Any:
    return Counter(values).most_common(1)[0][0] if values else None


class ActivityTracker:
    def __init__(self) -> None:
        self.playing = Tracked()
        """Discord id → JSON list of `[application_id or null, name]`."""
        self.nicks = Tracked()
        """Discord id → nick, of who is in `playing` only: what the bot keeps of a person beyond
        their Discord id is the name a list of who plays shows, and only while they play."""
        self._names: dict[str, str] = {}
        """Discord id → nick of every member the members feed named, in memory only: a presence
        update carries no nick, so a player's comes from here when they start playing."""

    def slices(self) -> dict[str, Tracked]:
        return {"playing": self.playing, "nicks": self.nicks}

    def guild(self, data: dict[str, Any]) -> None:
        for m in data.get("members") or []:
            self.member(m)
        if "presences" in data:
            self.playing.clear()
            for p in data["presences"]:
                self.presence(p)
            self._sync_all()

    def member(self, data: dict[str, Any]) -> None:
        """A member object of the members feed: their nick as Discord shows it now."""
        uid = user_id(data)
        if uid is None or is_bot(data):
            return
        name = display_name(data)
        if name is None:
            self._names.pop(uid, None)
        else:
            self._names[uid] = name
        self._sync(uid)

    def left(self, uid: str) -> None:
        self._names.pop(uid, None)
        self.playing.drop(uid)
        self.nicks.drop(uid)

    def forget_names(self) -> None:
        """The members feed went off: no nick it brought is kept."""
        self._names.clear()
        self.nicks.clear()

    def _sync(self, uid: str) -> None:
        if self.playing.get(uid) is None:
            self.nicks.drop(uid)
            return
        name = self._names.get(uid)
        # A holder that started again keeps a player's nick read back from Valkey until the
        # members feed names them again.
        if name is not None:
            self.nicks.set(uid, name)

    def _sync_all(self) -> None:
        for uid in list(self.nicks.values):
            self._sync(uid)
        for uid in list(self.playing.values):
            self._sync(uid)

    def presence(self, data: dict[str, Any]) -> None:
        uid = user_id(data)
        if uid is None:
            return
        games = []
        if data.get("status") not in (None, "offline") and not is_bot(data):
            for a in data.get("activities") or []:
                name = clean(str(a.get("name") or ""))
                if a.get("type") == PLAYING and name:
                    app = a.get("application_id")
                    games.append([None if app is None else str(app), name])
        if games:
            self.playing.set(uid, json.dumps(games))
        else:
            self.playing.drop(uid)
        self._sync(uid)

    def count(self, bots: frozenset[str]) -> list[dict[str, Any]]:
        groups: dict[str, dict[str, list[Any]]] = {}
        for uid, raw in self.playing.values.items():
            if uid in bots:
                continue
            seen: set[str] = set()  # one person is one player of a game, however many times
            for app, name in json.loads(raw):
                if name.casefold() in seen:
                    continue
                seen.add(name.casefold())
                group = groups.setdefault(name.casefold(), {"apps": [], "names": []})
                group["names"].append(name)
                if app is not None:
                    group["apps"].append(app)
        out = [
            {
                "application_id": majority(g["apps"]),
                "name": majority(g["names"]),
                "players": len(g["names"]),
            }
            for g in groups.values()
        ]
        out.sort(key=lambda a: (-a["players"], a["name"]))
        return out
