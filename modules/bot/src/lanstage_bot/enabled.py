"""The Discord bot switched off for an event (#745; contracts/bot.md, Feature flags): its commands
go from the event's server, every handler refuses, and it posts nothing there, while its binding,
channels and settings stay for when it is on again.

Unlike the bot's own feature flags, which count as off when the event's context does not carry
them, `bot.enabled` counts as on: a flag never saved leaves the bot as it was before the switch."""

from __future__ import annotations

from lanstage_kit.access import TenantContext

FLAG = "bot.enabled"


def on(ctx: TenantContext) -> bool:
    return ctx["flags"].get(FLAG, True) is not False


def serving(ctx: TenantContext | None) -> bool:
    """The bot works for the event: it is known, not archived, and the bot is on there."""
    return ctx is not None and ctx["status"] != "archived" and on(ctx)
