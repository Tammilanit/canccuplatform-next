"""The reminders before the doors open in Discord (#1602; contracts/bot.md, Alerts in Discord):
admin's `admin.ready.reminded` is one new message in the `alerts` channel, naming what is left,
with a link to the control center; shown once, never claimed from admin (no webhook carries it),
pinging nobody, and dropped when it waited over an hour."""

from __future__ import annotations

from datetime import timedelta

from conftest import Env
from test_alerts_discord import alerting, labels

READY = "admin.ready.reminded"
LEFT = [
    {"id": "bot.channels", "text": "The bot cannot post in #food", "severity": "serious"},
    {"id": "pizza.menu", "text": "Demo Grill has no menu", "severity": "minor"},
    {"id": "tournament.times", "text": "Demo Game Cup starts in the past", "severity": "minor"},
]


def reminded(which: str = "day", left: list[dict[str, str]] = LEFT) -> dict[str, object]:
    # Sat 28 Nov 2026 at 12:00 in Helsinki.
    return {
        "reminder": which,
        "doors_at": "2026-11-28T10:00:00+00:00",
        "time_zone": "Europe/Helsinki",
        "left": left,
        "ready": 12,
        "checked": 15,
    }


async def test_a_reminder_is_one_message_naming_what_is_left(env: Env) -> None:
    a = await alerting(env)
    await a.hear(READY, reminded())
    await a.tick()
    [post] = a.messages
    [embed] = post["embeds"]
    assert embed["title"] == "Before the doors open: 3 things left"
    assert embed["description"] == (
        "Doors open tomorrow, Sat 28 Nov at 12:00.\n\n"
        "**The bot cannot post in #food**\n"
        "Demo Grill has no menu\n"
        "Demo Game Cup starts in the past"
    )
    assert embed["footer"] == {"text": "12 of 15 ready"}
    assert labels(post) == ["Open the control center"]
    link = post["components"][0]["components"][0]["url"]
    assert link == "https://a.example.test/admin/"
    # Nobody is pinged, and admin holds no delivery of it: nothing is claimed.
    assert post["allowed_mentions"] == {"parse": []} and not post.get("content")
    assert a.admin.claims == []
    await a.tick()
    assert len(a.messages) == 1


async def test_the_week_and_the_two_hours_say_when() -> None:
    from lanstage_bot.ready_message import ready_embed

    week = ready_embed(reminded("week"))["description"]
    assert week.startswith("Doors open in 7 days, Sat 28 Nov at 12:00.")
    hours = ready_embed(reminded("hours", LEFT[1:2]))
    assert hours["title"] == "Before the doors open: 1 thing left"
    assert hours["description"].startswith("Doors open in 2 hours, at 12:00.")


async def test_a_long_list_names_eight_and_counts_the_rest() -> None:
    from lanstage_bot.ready_message import ready_embed

    many = [{"id": f"x.{n}", "text": f"Thing {n}", "severity": "minor"} for n in range(11)]
    text = ready_embed(reminded(left=many))["description"]
    assert "Thing 7" in text and "Thing 8" not in text
    assert text.endswith("…and 3 more on the control center.")


async def test_a_repeated_reminder_is_shown_once(env: Env) -> None:
    a = await alerting(env)
    from lanstage_kit import Event

    from lanstage_bot import alert_posts

    event = Event("r1", READY, 1, "2026-11-27T10:00:00+00:00", "admin", reminded(), tenant="ev-a")
    await alert_posts.record(a.d, event)
    await alert_posts.record(a.d, event)
    await a.tick()
    assert len(a.messages) == 1


async def test_without_an_alert_channel_nothing_is_kept(env: Env) -> None:
    a = await alerting(env, purposes=False)
    await a.hear(READY, reminded())
    await a.tick()
    assert a.messages == [] and a.admin.claims == []


async def test_one_that_waited_over_an_hour_is_dropped(env: Env) -> None:
    a = await alerting(env)
    a.sender.ready = lambda: False  # the client away
    await a.hear(READY, reminded())
    await a.tick()
    a.clock.now += timedelta(hours=1, minutes=1)
    a.sender.ready = lambda: True
    await a.tick()
    assert a.messages == [] and a.admin.released == []
    [row] = await env.fetch("ev-a", "SELECT pending FROM bot_alert_posts")
    assert row["pending"] == "[]"


async def test_the_hour_counts_from_when_it_was_due_not_from_when_it_came(env: Env) -> None:
    # Admin may send up to an hour late: due 50 minutes ago, it has 10 minutes left here.
    a = await alerting(env)
    a.sender.ready = lambda: False
    late = reminded("hours") | {"due_at": (a.clock.now - timedelta(minutes=50)).isoformat()}
    await a.hear(READY, late)
    await a.tick()
    a.clock.now += timedelta(minutes=11)
    a.sender.ready = lambda: True
    await a.tick()
    assert a.messages == []
    [row] = await env.fetch("ev-a", "SELECT pending FROM bot_alert_posts")
    assert row["pending"] == "[]"


async def test_one_late_from_admin_but_within_its_hour_is_shown(env: Env) -> None:
    b = await alerting(env)
    soon = reminded("day") | {"due_at": (b.clock.now - timedelta(minutes=50)).isoformat()}
    await b.hear(READY, soon)
    await b.tick()
    assert len(b.messages) == 1


async def test_a_channel_refused_for_good_drops_it_without_admin(env: Env) -> None:
    a = await alerting(env)
    del env.discord.guilds[next(iter(env.discord.guilds))].channels[a.channel]
    await a.hear(READY, reminded())
    await a.tick()
    assert a.messages == [] and a.admin.released == []
    [row] = await env.fetch("ev-a", "SELECT pending FROM bot_alert_posts")
    assert row["pending"] == "[]"
