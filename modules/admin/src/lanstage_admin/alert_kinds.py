"""The alert kinds (D1 A, step 10 plan): a fixed catalogue, each with its audience, its state, how
long it waits by default (D2 A) and its words (L2): a title, what still works and what to check,
grown from Health's built "What to check" (health_view.py). A kind is code with tests; more come
by issue."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from .pages import part_name

Audience = Literal["platform", "event", "subject"]


@dataclass(frozen=True)
class Kind:
    key: str
    audience: Audience
    state: Literal["down", "slow"]
    delay_s: int  # after the subject is confirmed not ok (D2 A)
    badge: str


KINDS: dict[str, Kind] = {
    k.key: k
    for k in (
        # Parts: three checks in a row (30 s) confirm before the engine sees them (alert_facts).
        Kind("part_down", "platform", "down", 0, "Down"),
        Kind("part_slow", "platform", "slow", 300, "Slow"),
        # Screen counts its own 45 s offline window first, so 2 min from `screen.device.offline`.
        Kind("screen_dark", "event", "down", 120, "Down"),
        Kind("screen_stuck", "event", "slow", 60, "Stuck"),
        Kind("bot_offline", "event", "down", 60, "Down"),
        Kind("storage_nearly_full", "event", "slow", 0, "Nearly full"),
        # Raised by the fixes (the next ticket); heard by the audience of the fix's subject.
        Kind("fix_gave_up", "subject", "down", 0, "Gave up"),
        Kind("fix_blocked", "subject", "slow", 0, "Blocked"),
    )
}
EVENT_KINDS = tuple(k for k, v in KINDS.items() if v.audience == "event")

# What a part that is down means, for the superadmin (health_view.MEANS speaks to event crew).
_PART_MEANS = {
    "postgres": "Every part that keeps data waits for it.",
    "valkey": "Events between parts wait; pages keep answering.",
}
_BOT_CHECKS = {
    "token_invalid": "Discord refused the bot's token: set a new one on the Discord page.",
    "intents_missing": "The bot lacks an intent it needs: turn it on in Discord's developer page.",
    "discord_unavailable": "Discord itself is not answering; it usually comes back by itself.",
}


@dataclass(frozen=True)
class Words:
    title: str
    still_works: str
    to_check: tuple[str, ...]


def words(
    kind: str,
    name: str,
    *,
    subject: str = "",
    parts: tuple[str, ...] = (),
    detail: str = "",
) -> Words:
    """The incident in words the crew can act on; `detail` is the kind's one fact (a part's
    failing checks, the bot's error code, the storage percentage)."""
    if subject.startswith("cause:"):
        return Words(
            f"{name} is not answering",
            f"{len(parts)} parts depend on it and are down with it: {', '.join(parts)}."
            if len(parts) != 1
            else f"{parts[0]} depends on it and is down with it.",
            ("Open Stack health: the cause comes first.", "Check the VM's disk and memory."),
        )
    if kind in ("part_down", "part_slow"):
        key = subject.removeprefix("part:")
        said = (f"It says: {detail}.",) if detail else ()
        if kind == "part_slow":
            return Words(
                f"{part_name(key)} is slow",
                "It still answers, more slowly than it should.",
                (*said, "Look at its answer time on Stack health."),
            )
        return Words(
            f"{part_name(key)} is down",
            _PART_MEANS.get(key, "The other parts keep working."),
            (*said, "Docker restarts a part that stopped; give it a minute.", "Read its log."),
        )
    if kind == "screen_dark":
        many = len(parts) >= 2
        return Words(
            f"{len(parts)} screens in {name} are dark" if many else f"{name} is dark",
            f"{name} shows nowhere now." if many else "The other screens keep playing.",
            (
                "Is the screen on, and is its cable in?",
                "Is the venue's network up where it stands?",
                "Open Devices to see when it was last seen.",
            ),
        )
    if kind == "screen_stuck":
        return Words(
            f"{name} shows nothing",
            # The card's first line already says it is online and draws nothing (#1591).
            "It still checks in, so a reload from Devices reaches it.",
            ("Reload it from Devices.", "If it stays blank, restart the screen's browser."),
        )
    if kind == "bot_offline":
        return Words(
            "The Discord bot is offline",
            "Discord commands and posts wait; screens and pages keep working.",
            (_BOT_CHECKS.get(detail, "Open the Discord page's Overview."),),
        )
    if kind == "storage_nearly_full":
        return Words(
            f"Storage is {detail or 'nearly'}% full",
            "Uploads still work until it is full.",
            ("Delete photos or files the event no longer needs.", "Ask for a larger quota."),
        )
    if kind == "fix_gave_up":
        return Words(
            f"The fix for {name} gave up",
            "It tried three times in 30 minutes; it tries no more until it is back.",
            ("Look at it by hand.",),
        )
    return Words(
        f"The fix for {name} was blocked",
        "Something live runs where it would act, so it did not.",
        ("Fix it by hand when the hall allows.",),
    )


def back_title(kind: str, name: str, *, subject: str = "", parts: tuple[str, ...] = ()) -> str:
    """A recovery's title (frame 04, "… is back"): the Discord message it edits says the problem
    is over, never still "is down" above "Back after N min"."""
    if subject.startswith("cause:"):
        return f"{name} answers again"
    if kind in ("part_down", "part_slow"):
        return f"{part_name(subject.removeprefix('part:'))} is back"
    if kind == "screen_dark" and len(parts) >= 2:
        return f"The screens in {name} are back"
    if kind == "screen_stuck":
        return f"{name} shows again"
    if kind == "bot_offline":
        return "The Discord bot is back"
    if kind == "storage_nearly_full":
        return "Storage has room again"
    return f"{name} is back"
