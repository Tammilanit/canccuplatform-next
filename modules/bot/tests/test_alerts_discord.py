"""Alerts in Discord (#1303): one living message per incident, claimed from admin first, the
role mentioned on Down only, reminders as replies, and the caps (O3)."""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta
from typing import Any

from conftest import API, NOW, SHARED_ID, SUPERADMIN, Env
from lanstage_kit import Event, TenantsUnavailable
from test_framework import KEY
from test_guild import bound

from lanstage_bot import alert_posts
from lanstage_bot.alert_sender import AlertSender
from lanstage_bot.components import ComponentKeys
from lanstage_bot.deps import Deps
from lanstage_bot.rest import RestClient
from lanstage_bot.router import Directory

ROLE = "100000000000000777"
OPENED = {
    "id": "inc1",
    "kind": "part_down",
    "subject": "tournament",
    "title": "Tournament is down",
    "audience": "event",
    "state": "down",
    "since": (NOW - timedelta(minutes=2)).isoformat(),
    "deliver": True,
}


@dataclass
class FakeAdmin:
    taken: set[str] = field(default_factory=set)
    claims: list[tuple[str | None, str]] = field(default_factory=list)
    released: list[tuple[str | None, str]] = field(default_factory=list)

    async def claim(self, scope: str | None, event_id: str) -> bool:
        self.claims.append((scope, event_id))
        return event_id not in self.taken

    async def release(self, scope: str | None, event_id: str) -> None:
        self.released.append((scope, event_id))


@dataclass
class Clock:
    now: datetime = NOW

    def __call__(self) -> datetime:
        return self.now


@dataclass
class Alerts:
    env: Env
    d: Deps
    sender: AlertSender
    admin: FakeAdmin
    channel: str
    clock: Clock
    n: int = 0

    async def hear(self, type_: str, data: dict[str, Any], tenant: str | None = "ev-a") -> str:
        self.n += 1
        event_id = f"e{self.n}"
        event = Event(event_id, type_, 1, NOW.isoformat(), "admin", data, tenant=tenant)
        await alert_posts.record(self.d, event)
        return event_id

    async def tick(self) -> None:
        await self.sender.tick()

    @property
    def messages(self) -> list[dict[str, Any]]:
        return self.env.discord.messages.get(self.channel, [])


async def alerting(env: Env, *, purposes: bool = True) -> Alerts:
    guild = await bound(env)
    channel = env.discord.add_channel(guild.id, "crew-alerts")
    if purposes:
        for purpose, target in (("alerts", channel), ("alert_role", ROLE)):
            await env.sql(
                "ev-a",
                "INSERT INTO bot_purposes (purpose, target_id, updated_at) VALUES ($1, $2, $3)",
                purpose,
                target,
                NOW,
            )
    env.contexts["ev-a"]["primary_hostname"] = "a.example.test"
    clock = Clock()
    d = replace(env.deps, now=clock, components=ComponentKeys.from_service_key(KEY))
    admin = FakeAdmin()
    sender = AlertSender(d, SHARED_ID, Directory(d), admin)  # type: ignore[arg-type]
    app = env.discord.applications[SHARED_ID]
    sender.rest = RestClient(app.token, http=env.discord.http_client(), api_url=API)
    sender.ready = lambda: True
    return Alerts(env, d, sender, admin, channel, clock)


def labels(message: dict[str, Any]) -> list[str]:
    return [b["label"] for row in message["components"] for b in row["components"]]


async def test_a_down_incident_is_one_message_with_buttons_and_the_role(env: Env) -> None:
    a = await alerting(env)
    await a.hear("admin.alert.opened", OPENED)
    await a.tick()
    [post] = a.messages
    assert post["content"] == f"<@&{ROLE}>"
    assert post["allowed_mentions"] == {"parse": [], "roles": [ROLE]}
    assert post["embeds"][0]["title"] == "Tournament is down"
    assert labels(post) == ["Acknowledge", "Mute 1 h", "Open in admin"]
    link = [b for row in post["components"] for b in row["components"]][-1]["url"]
    assert link.endswith("/admin/health-view/incidents/inc1")
    assert a.admin.claims == [("ev-a", "e1")]
    await a.tick()
    assert len(a.messages) == 1  # shown once
    [row] = await env.fetch("ev-a", "SELECT message_id, pending FROM bot_alert_posts")
    assert row["message_id"] == post["id"] and row["pending"] == "[]"


ACKER = "100000000000000902"
ACKED = {"id": "inc1", "actor_user_id": "u_two", "note": "Going to the PC", "deliver": True}


async def test_an_ack_and_the_recovery_edit_the_same_message(env: Env) -> None:
    env.users.discord_ids["u_two"] = ACKER
    a = await alerting(env)
    await a.hear("admin.alert.opened", OPENED)
    await a.tick()
    await a.hear("admin.alert.acked", ACKED)
    await a.tick()
    [post] = a.messages
    assert labels(post) == ["Mute 1 h", "Open in admin"]
    # Who acked shows as their name (a user mention that pings nobody); the role's mention
    # was for the first post only (frame 04).
    assert f"<@{ACKER}> is on it: “Going to the PC”." in post["embeds"][0]["description"]
    assert post["content"] == "" and post["allowed_mentions"] == {"parse": []}
    back = {"id": "inc1", "title": "Tournament is back", "down_seconds": 300, "deliver": True}
    await a.hear("admin.alert.recovered", back)
    await a.tick()
    [post] = a.messages
    assert labels(post) == ["Open in admin"]
    assert post["embeds"][0]["title"] == "Tournament is back"
    assert post["embeds"][0]["description"].endswith(f"Acked by <@{ACKER}>.")
    assert post["edited_timestamp"] is not None


async def test_an_acker_without_a_discord_account_is_someone(env: Env) -> None:
    a = await alerting(env)
    await a.hear("admin.alert.opened", OPENED)
    await a.hear("admin.alert.acked", ACKED)
    await a.tick()
    [post] = a.messages
    assert "Someone is on it: “Going to the PC”." in post["embeds"][0]["description"]


async def test_a_slow_incident_mentions_nobody(env: Env) -> None:
    a = await alerting(env)
    await a.hear("admin.alert.opened", {**OPENED, "state": "slow"})
    await a.tick()
    [post] = a.messages
    assert "content" not in post or not post["content"]
    assert post["allowed_mentions"] == {"parse": []}


async def test_a_reminder_is_a_reply_under_the_message(env: Env) -> None:
    a = await alerting(env)
    await a.hear("admin.alert.opened", OPENED)
    await a.tick()
    reminded = {"id": "inc1", "since": OPENED["since"], "number": 1, "deliver": True}
    await a.hear("admin.alert.reminded", reminded)
    await a.tick()
    first, reply = a.messages
    assert reply["message_reference"]["message_id"] == first["id"]
    assert reply["allowed_mentions"] == {"parse": []}


async def test_nothing_is_shown_for_what_admin_does_not_deliver(env: Env) -> None:
    a = await alerting(env)
    await a.hear("admin.alert.opened", {**OPENED, "deliver": False})
    await a.hear("admin.health.changed", {**OPENED})
    await a.tick()
    assert a.messages == [] and a.admin.claims == []


async def test_a_repeated_event_is_shown_once(env: Env) -> None:
    a = await alerting(env)
    event = Event("same", "admin.alert.opened", 1, NOW.isoformat(), "admin", OPENED, tenant="ev-a")
    await alert_posts.record(a.d, event)
    await alert_posts.record(a.d, event)
    await a.tick()
    assert len(a.messages) == 1 and a.admin.claims == [("ev-a", "same")]


async def test_what_the_webhook_has_taken_is_not_posted(env: Env) -> None:
    a = await alerting(env)
    a.admin.taken.add("e1")
    await a.hear("admin.alert.opened", OPENED)
    await a.tick()
    await a.tick()
    assert a.messages == [] and a.admin.claims == [("ev-a", "e1")]


async def test_without_an_alert_channel_nothing_is_claimed(env: Env) -> None:
    a = await alerting(env, purposes=False)
    await a.hear("admin.alert.opened", OPENED)
    await a.tick()
    assert a.admin.claims == []


async def test_a_channel_refused_for_good_gives_the_event_back_to_admin(env: Env) -> None:
    a = await alerting(env)
    del env.discord.guilds[next(iter(env.discord.guilds))].channels[a.channel]
    await a.hear("admin.alert.opened", OPENED)
    await a.tick()
    assert a.admin.released == [("ev-a", "e1")]
    [row] = await env.fetch("ev-a", "SELECT pending FROM bot_alert_posts")
    assert row["pending"] == "[]"


async def test_past_ten_new_messages_a_digest_stands_for_the_rest(env: Env) -> None:
    a = await alerting(env)
    for i in range(13):
        await a.hear("admin.alert.opened", {**OPENED, "id": f"inc{i}", "state": "slow"})
    await a.tick()
    assert len(a.messages) == 11
    digest = a.messages[-1]
    assert "3" in digest["embeds"][0]["title"] + digest["embeds"][0].get("description", "")
    a.clock.now += timedelta(minutes=11)
    await a.hear("admin.alert.opened", {**OPENED, "id": "later", "state": "slow"})
    await a.tick()
    assert len(a.messages) == 12  # a new window: a message of its own


async def test_platform_alerts_go_to_the_platform_binding(env: Env) -> None:
    a = await alerting(env)
    guild = env.discord.add_guild("Platform crew", bots=[SHARED_ID])
    channel = env.discord.add_channel(guild.id, "platform-alerts")
    await env.platform_sql(
        "INSERT INTO bot_platform_binding (guild_id, alerts_channel_id, bound_by, bound_at)"
        " VALUES ($1, $2, 'u_root', $3)",
        guild.id,
        channel,
        NOW,
    )
    await a.hear("admin.alert.opened", {**OPENED, "audience": "platform"}, tenant=None)
    await a.tick()
    [post] = env.discord.messages[channel]
    assert a.messages == []
    assert a.admin.claims == [(None, "e1")]
    link = [b for row in post["components"] for b in row["components"]][-1]["url"]
    assert link == f"https://{SUPERADMIN}/admin/stack/incidents/inc1"
    custom = post["components"][0]["components"][0]["custom_id"]
    keys = a.d.components
    assert keys is not None
    signed = keys.read(custom, ":platform", NOW + timedelta(days=2), max_age=None)
    assert signed is not None
    assert (signed.command, signed.step, signed.args) == ("platform", "ack", "inc1")


async def test_a_failed_tenants_lookup_skips_one_tick_and_never_the_platform(env: Env) -> None:
    a = await alerting(env)
    guild = env.discord.add_guild("Platform crew", bots=[SHARED_ID])
    channel = env.discord.add_channel(guild.id, "platform-alerts")
    await env.platform_sql(
        "INSERT INTO bot_platform_binding (guild_id, alerts_channel_id, bound_by, bound_at)"
        " VALUES ($1, $2, 'u_root', $3)",
        guild.id,
        channel,
        NOW,
    )
    real = a.sender._directory.context
    failures = [TenantsUnavailable("tenants is down")]

    async def flaky(tenant: str, *, fresh: bool = False) -> Any:
        if failures:
            raise failures.pop()
        return await real(tenant, fresh=fresh)

    a.sender._directory.context = flaky  # type: ignore[method-assign]
    await a.hear("admin.alert.opened", OPENED)
    await a.hear("admin.alert.opened", {**OPENED, "audience": "platform"}, tenant=None)
    await a.tick()
    assert len(env.discord.messages[channel]) == 1  # the platform's alert still goes out
    assert a.messages == []
    await a.tick()
    assert len(a.messages) == 1  # the event's, on the next tick


async def test_a_tick_that_raises_does_not_end_the_loop(env: Env) -> None:
    a = await alerting(env)
    ticks: list[int] = []

    async def tick() -> None:
        ticks.append(len(ticks))
        if len(ticks) == 1:
            raise RuntimeError("one bad tick")

    class Stop(Exception):
        pass

    async def sleep(_: float) -> None:
        if len(ticks) == 3:
            raise Stop

    a.sender.tick = tick  # type: ignore[method-assign]
    try:
        await a.sender.run(sleep)
    except Stop:
        pass
    assert ticks == [0, 1, 2]
