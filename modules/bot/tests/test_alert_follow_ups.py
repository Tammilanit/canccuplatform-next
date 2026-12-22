"""Alerts in Discord (#1303), the review's follow-ups (#1417): the role only on the incident's
first post, no event of an incident lost to a race, a refusal given back to admin for sure."""

from __future__ import annotations

from conftest import Env
from test_alerts_discord import ACKED, OPENED, ROLE, alerting


async def test_a_later_event_posted_new_pings_nobody(env: Env) -> None:
    """The webhook carried `opened`; the crew's ack is the bot's first post of the incident."""
    a = await alerting(env)
    a.admin.taken.add("e1")
    await a.hear("admin.alert.opened", OPENED)
    await a.hear("admin.alert.acked", ACKED)
    await a.tick()
    [post] = a.messages
    assert not post.get("content") and post["allowed_mentions"] == {"parse": []}


async def test_a_message_posted_again_pings_nobody(env: Env) -> None:
    a = await alerting(env)
    await a.hear("admin.alert.opened", OPENED)
    await a.tick()
    [first] = a.messages
    assert first["content"] == f"<@&{ROLE}>"
    a.env.discord.messages[a.channel].clear()  # deleted by someone: the next event posts again
    await a.hear("admin.alert.acked", ACKED)
    await a.tick()
    [again] = a.messages
    assert not again.get("content") and again["allowed_mentions"] == {"parse": []}


async def test_the_first_reminder_of_an_incident_told_late_is_its_first_post(env: Env) -> None:
    """Opened outside the alert window: the reminder when the window opens is the first post."""
    a = await alerting(env)
    await a.hear("admin.alert.opened", {**OPENED, "deliver": False})
    first = {**OPENED, "number": 0, "first": True}
    await a.hear("admin.alert.reminded", first)
    await a.tick()
    [post] = a.messages
    assert post["content"] == f"<@&{ROLE}>"
