"""Every flag the bot works under is declared in contracts/flags.yaml (contracts/tenants.md,
Feature flags): a flag the event's context does not carry counts as off for the bot, so an
undeclared one leaves its feature off everywhere, as `tournament.enabled` left match voice
(#1038)."""

from __future__ import annotations

from pathlib import Path

import yaml

from lanstage_bot import commands, enabled, finals_settings
from lanstage_bot.match_voice import FLAG as MATCH_VOICE
from lanstage_bot.purposes import CATALOGUE
from lanstage_bot.router import MATCH_VOICE_FLAG
from lanstage_bot.setup_check import FEATURES

FLAGS = Path(__file__).resolve().parents[3] / "contracts" / "flags.yaml"


def declared() -> dict[str, dict[str, bool]]:
    flags: dict[str, dict[str, bool]] = yaml.safe_load(FLAGS.read_text())["flags"]
    return flags


def test_every_flag_the_bot_names_is_declared() -> None:
    named = {p.flag for p in CATALOGUE} | {f.flag for f in FEATURES}
    named |= {c.flag for c in commands.COMMANDS} | {MATCH_VOICE, MATCH_VOICE_FLAG, enabled.FLAG}
    named.add(finals_settings.FLAG)
    assert sorted(f for f in named if f is not None and f not in declared()) == []


def test_the_tournament_is_on_by_default() -> None:
    assert declared()["tournament.enabled"] == {"default": True}


def test_the_bot_is_on_by_default() -> None:
    # Off only where an organiser switched it off (#745): never by a missing default.
    assert declared()[enabled.FLAG] == {"default": True}
