"""The rights presets: names the modules' contracts give to lists of rights (contracts/admin.md,
Granting rights: Presets).

A preset is never a role: granting one adds its rights to the member's list in one `PUT`, and each
can then be taken away alone. tests/test_rights_presets.py holds this list to the contracts: a
preset `<module>_<name>` that `contracts/<module>.md` defines must be here, with the rights its
line names (the tournament's `tournament_lead` and `tournament_crew` included).

Each module with settings has a lead preset (#746): its crew preset's rights, or its own where it
has none, and `<module>.settings.write`, which changes that module's settings and no other's.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Preset:
    id: str
    module: str
    rights: tuple[str, ...]

    def to_json(self) -> dict[str, object]:
        return {"id": self.id, "module": self.module, "rights": list(self.rights)}


SCREEN_CREW = (
    "screen.devices.read",
    "screen.devices.pair",
    "screen.devices.write",
    "screen.ticker.write",
    "agenda.items.write",
    "agenda.crew.read",
    "games.ignore.write",
    "games.notes.write",
)
MOMENTS_CREW = (
    "moments.read",
    "moments.announce",
    "moments.take",
    "moments.scenes.take",
    "games.ignore.write",
    "games.notes.write",
)

PRESETS: tuple[Preset, ...] = (
    # contracts/screen.md, Rights: a delay moves crew items too, so the agenda rights come along.
    # Each crew preset also ignores what is no game at a LAN (`games.ignore.write`, #1262) and
    # writes the games' notes and wiki links (`games.notes.write`, #1264).
    Preset("screen_crew", "screen", SCREEN_CREW),
    Preset("screen_lead", "screen", (*SCREEN_CREW, "screen.settings.write")),
    # contracts/moments.md, Rights: `moments.emergency` is granted one by one, never in a preset.
    Preset("moments_crew", "moments", MOMENTS_CREW),
    Preset("moments_lead", "moments", (*MOMENTS_CREW, "moments.settings.write")),
    # contracts/tournament.md, Rights: the lead also holds the settings; both run sessions.
    Preset(
        "tournament_lead",
        "tournament",
        (
            "tournament.settings.write",
            "tournament.crew.manage",
            "matches.run.read",
            "matches.run.manage",
        ),
    ),
    Preset(
        "tournament_crew",
        "tournament",
        (
            "tournament.crew.manage",
            "matches.run.read",
            "matches.run.manage",
            "games.ignore.write",
            "games.notes.write",
        ),
    ),
    # The leads of the modules without a crew preset: their own rights and their settings.
    Preset(
        "agenda_lead", "agenda", ("agenda.items.write", "agenda.crew.read", "agenda.settings.write")
    ),
    Preset("bot_lead", "bot", ("bot.connection.read", "bot.presence.read", "bot.settings.write")),
    Preset(
        "games_lead",
        "games",
        (
            "games.catalogue.moderate",
            "games.ignore.write",
            "games.notes.write",
            "games.settings.write",
        ),
    ),
    Preset(
        "notify_lead",
        "notify",
        (
            "notify.checkin.display",
            "notify.topics.write",
            "notify.stats.read",
            "notify.settings.write",
        ),
    ),
    Preset(
        "pizza_lead",
        "pizza",
        (
            "pizza.order.open",
            "pizza.order.manage",
            "pizza.menu.write",
            "pizza.record.read",
            "pizza.settings.write",
        ),
    ),
    # contracts/admin.md, Rights: whoever is on duty sees Health and acks or mutes an alert,
    # without the settings (U1). The step 10 plan names it plainly, without a module prefix.
    Preset("on_duty", "admin", ("admin.health.read", "admin.alerts.ack", "admin.alerts.mute")),
)
