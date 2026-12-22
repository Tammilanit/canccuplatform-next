"""The parts of an event and their switches (#745; the admin control room brief, sheet 04, U4 A,
D2 A): the four always on, the rest each with its `<module>.enabled` flag (contracts/flags.yaml)
and what happens while it is off."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class Part:
    module: str
    name: str
    about: str
    # What happens while it is off (sheet 04 C), after "While <name> is off:".
    off: tuple[str, ...] = ()


# Always on (U4 A): the event cannot run without them, so they have no switch.
ALWAYS_ON = (
    Part("agenda", "Run of show", "The event's one schedule"),
    Part("admin", "Admin", "Settings, people and health"),
    Part("tenants", "Sign-in", "Who gets in, and their roles"),
    Part("theming", "Look", "The event's look on every page"),
)
_PAGES = "its pages say it is not at this event"
# The rest in sheet 04's order. Each line is what that part does while off (#745, contracts).
SWITCHED = (
    Part(
        "screen",
        "Screens",
        "Hall screens and their content",
        (
            f"Screens leaves the menu; {_PAGES}.",
            "The hall screens stay paired but show nothing but an emergency until Screens is on "
            "again.",
            "Schedules, content and pairings stay as they are.",
        ),
    ),
    Part(
        "pizza",
        "Food",
        "Group pizza orders and pickup",
        (
            f"Food leaves the menu and the hub; {_PAGES}.",
            "Pizza orders stay in the run of show, but nothing opens, closes or reminds.",
            "The food box leaves the screens and Food's Discord commands go away.",
        ),
    ),
    Part(
        "tournament",
        "Tournament",
        "Sessions, matches and standings",
        (
            f"Tournament leaves the menu and the hub; {_PAGES}.",
            "Its boxes leave the screens and its Discord commands go away.",
        ),
    ),
    Part(
        "moments",
        "Moments",
        "Announcements, spotlights and stories",
        (
            f"Moments leaves the menu; {_PAGES}.",
            "Its rules, scheduled announcements and stories stop, and its moments leave the "
            "screens until it is on again.",
            "An emergency still reaches the screens: the emergency page stays open.",
        ),
    ),
    Part(
        "notify",
        "Notifications",
        "Push to phones and browsers",
        (
            f"Notifications leaves the menu and the hub; {_PAGES}.",
            "No push goes out, neither scheduled nor sent by hand. Subscriptions stay.",
        ),
    ),
    Part(
        "games",
        "Games",
        "What people play right now",
        (
            f"Games leaves the menu and the hub; {_PAGES}.",
            "Its boxes leave the screens and its Discord commands go away.",
        ),
    ),
    Part(
        "bot",
        "Discord bot",
        "Commands and posts in Discord",
        (
            "The bot's commands go from the event's server and it posts nothing there.",
            "Its channels and settings stay.",
        ),
    ),
)
PARTS = {p.module: p for p in (*ALWAYS_ON, *SWITCHED)}
# Organiser settings a part keeps on its own pages, where it declares none in admin: Moments' times
# and limits under Priorities (and Cues); Tournament's are per tournament, on its settings page,
# which opens with the tournament picker.
OWN_SETTINGS = {"moments": "/moments/priorities", "tournament": "/tournament/crew/settings"}


def flag_of(module: str) -> str:
    return f"{module}.enabled"


def is_on(flags: Mapping[str, Any] | None, module: str) -> bool:
    """On unless its flag says false: a flag never saved is on (contracts/flags.yaml)."""
    return flags is None or dict(flags.get("flags", {})).get(flag_of(module)) is not False


def count(n: int, one: str, many: str) -> str:
    return f"{n} {one if n == 1 else many}"


def number(found: Mapping[str, Any], field: str) -> int:
    return int(found.get(field) or 0)
