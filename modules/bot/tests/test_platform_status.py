"""`/platform status` and the platform guild's answers (#1303; contracts/bot.md, Commands and The
platform guild): the event's view through the person's acting token, the stack's view for a
superadmin, the platform buttons on admin's internal platform paths, every answer private."""

from __future__ import annotations

import json
from dataclasses import dataclass, field, replace
from datetime import timedelta
from typing import Any

import httpx
from conftest import API, NOW, SHARED_ID, SUPERADMIN, Env
from lanstage_kit import ACTING_HEADER, SERVICE_HEADER, ServiceIdentity
from test_framework import BOT_ADMIN, CREW, KEY, STRANGER, Outside, World, interactions_with, member
from test_framework import run as run_in_event
from test_framework import world as world

from lanstage_bot.alert_admin import AlertAdmin
from lanstage_bot.alert_sender import PLATFORM_KEY
from lanstage_bot.components import ComponentKeys
from lanstage_bot.platform_command import PLATFORM
from lanstage_bot.platform_guild import PlatformGuild
from lanstage_bot.rest import RestClient

OPEN_AT = (NOW - timedelta(minutes=6)).isoformat()
NOT_SUPER, NO_MFA = "100000000000000904", "100000000000000905"


def slash(**who: Any) -> dict[str, Any]:
    data = {"name": "platform", "options": [{"name": "status", "type": 1, "options": []}]}
    return {**member(**who), "type": 2, "data": data}


@dataclass
class EventAdmin(Outside):
    """Admin's incidents API as the person's acting token reads it."""

    reads: list[tuple[str, str]] = field(default_factory=list)
    count: int = 12

    async def __call__(self, request: httpx.Request) -> httpx.Response:
        if request.url.host == "admin" and request.url.path == "/api/admin/incidents":
            self.reads.append((str(request.url.params), request.headers[ACTING_HEADER]))
            incidents = [
                {"id": f"inc{i}", "title": f"Screen {i} is dark", "state": "down",
                 "opened_at": OPEN_AT, "acked_at": OPEN_AT if i == 0 else None}
                for i in range(self.count)
            ]  # fmt: skip
            return httpx.Response(200, json={"incidents": incidents, "in_window": False})
        return await super().__call__(request)


async def test_status_in_an_event_guild_is_the_event_s_view_for_the_asker_only(
    world: World,
) -> None:
    outside = EventAdmin()
    world.outside = outside
    await run_in_event(world, slash(user=CREW), interactions_with(world, PLATFORM))
    assert outside.reads == [("state=open", f"acting-{CREW}")]
    assert world.answers[0] == {"type": 5, "data": {"flags": 64}}
    [shown] = world.shown["embeds"]
    assert shown["title"].endswith(": 12 need you")
    lines = shown["description"].split("\n")
    assert len(lines) == 12  # ten incidents, the rest counted, the window
    assert lines[0].startswith("Down: Screen 0 is dark (since <t:")
    assert lines[0].endswith(":t>, acked)")
    assert lines[10] == "… and 2 more on Health."
    assert lines[11] == "Alerts are not sent now: outside the alert window."
    [[health]] = [row["components"] for row in world.shown["components"]]
    assert health["label"] == "Open Health" and health["url"].endswith("/admin/health-view")


async def test_status_with_nothing_open_is_all_clear(world: World) -> None:
    world.outside = EventAdmin(count=0)
    await run_in_event(world, slash(user=CREW), interactions_with(world, PLATFORM))
    [shown] = world.shown["embeds"]
    assert shown["title"].endswith(": all clear")


@dataclass
class PlatformAdmin:
    """Admin's internal platform paths: who may act, and what was asked."""

    calls: list[tuple[str, str, str]] = field(default_factory=list)

    def __call__(self, request: httpx.Request) -> httpx.Response:
        assert request.headers["x-lanstage-bot-admin-key"] == BOT_ADMIN.decode()
        ServiceIdentity("admin", KEY).require(request.headers[SERVICE_HEADER], ["bot"])
        if request.method == "GET":
            who = request.url.params["discord_user_id"]
        else:
            who = json.loads(request.read())["discord_user_id"]
        self.calls.append((request.method, request.url.path, who))
        refusal = {
            STRANGER: (404, "no_account"),
            NOT_SUPER: (403, "superadmin_required"),
            NO_MFA: (403, "mfa_required"),
        }.get(who)
        if refusal is not None:
            status, code = refusal
            return httpx.Response(status, json={"error": {"code": code, "message": "x"}})
        if request.url.path == "/internal/admin/platform/status":
            parts = [
                {"name": "postgres", "status": "ok"},
                {"name": "tournament", "status": "down"},
            ]
            incidents = [
                {"id": "inc1", "title": "Tournament is down", "state": "down", "opened_at": OPEN_AT}
            ]
            return httpx.Response(
                200,
                json={
                    "parts": parts,
                    "live_events": 2,
                    "incidents": incidents,
                    "versions": ["v1.4.0"],
                    "in_window": True,
                },
            )
        return httpx.Response(200, json={"incident": {"id": "inc1"}})


@dataclass
class Stack:
    env: Env
    admin: PlatformAdmin
    guild: PlatformGuild
    keys: ComponentKeys

    async def ask(self, data: dict[str, Any]) -> dict[str, Any]:
        """The private answer the person sees."""
        await self.guild("INTERACTION_CREATE", data)
        assert self.env.discord.interaction_answers[-1][1] == {"type": 5, "data": {"flags": 64}}
        shown = dict(self.env.discord.interaction_edits[-1][1])
        assert shown["flags"] == 64
        return shown


def stack(env: Env) -> Stack:
    admin = PlatformAdmin()
    keys = ComponentKeys.from_service_key(KEY)
    d = replace(env.deps, components=keys)
    http = httpx.AsyncClient(transport=httpx.MockTransport(admin))
    alerts = AlertAdmin("http://admin", ServiceIdentity("bot", KEY), BOT_ADMIN, http)
    app = env.discord.applications[SHARED_ID]
    rest = RestClient(app.token, http=env.discord.http_client(), api_url=API)
    return Stack(env, admin, PlatformGuild(d, alerts, lambda: rest), keys)


_ids = iter(range(100000000000003000, 100000000000004000))


def asked(user: str, **rest: Any) -> dict[str, Any]:
    interaction = str(next(_ids))
    return {
        "id": interaction,
        "token": f"tok-{interaction}",
        "guild_id": "100000000000000601",
        "member": {"user": {"id": user}},
        **rest,
    }


def status_command(user: str = CREW) -> dict[str, Any]:
    return asked(user, type=2, data={"name": "platform", "options": [{"name": "status"}]})


def pressed(s: Stack, step: str, user: str = CREW) -> dict[str, Any]:
    custom = s.keys.make(PLATFORM_KEY, "platform", step, "inc1", NOW - timedelta(days=3))
    return asked(user, type=3, data={"custom_id": custom, "component_type": 2})


async def test_status_in_the_platform_guild_is_the_stack_s_view(env: Env) -> None:
    s = stack(env)
    shown = await s.ask(status_command())
    assert s.admin.calls == [("GET", "/internal/admin/platform/status", CREW)]
    [view] = shown["embeds"]
    assert view["title"] == "Stack: 1 of 2 not ok"
    lines = view["description"].split("\n")
    assert lines[0] == "tournament: down"
    assert "Live events: 2" in lines and "Open platform incidents:" in lines
    assert any(line.startswith("Down: Tournament is down") for line in lines)
    assert lines[-2:] == ["Version v1.4.0", "Platform alerts are sent now."]
    [[link]] = [row["components"] for row in shown["components"]]
    assert link["url"] == f"https://{SUPERADMIN}/admin/stack"


async def test_acknowledge_on_a_platform_alert_goes_to_admin_s_platform_path(env: Env) -> None:
    s = stack(env)
    shown = await s.ask(pressed(s, "ack"))
    assert s.admin.calls == [("POST", "/internal/admin/platform/incidents/inc1/ack", CREW)]
    assert shown["content"] == "Acked: the reminders stop."
    shown = await s.ask(pressed(s, "mute"))
    assert s.admin.calls[-1] == ("POST", "/internal/admin/platform/incidents/inc1/mute", CREW)
    assert shown["content"].startswith("Muted for 1 hour, until <t:")


async def test_a_button_signed_for_an_event_is_old_in_the_platform_guild(env: Env) -> None:
    s = stack(env)
    custom = s.keys.make("ev-a", "platform", "ack", "inc1", NOW)
    shown = await s.ask(asked(CREW, type=3, data={"custom_id": custom, "component_type": 2}))
    assert s.admin.calls == []
    assert shown["content"] == "This button is old. Run the command again."


async def test_who_may_not_act_gets_it_in_words(env: Env) -> None:
    s = stack(env)
    said = {
        NOT_SUPER: "Only a superadmin may do this here.",
        NO_MFA: "Turn on two-factor on your Discord account first.",
        STRANGER: "Sign in once on the superadmin hostname to act from Discord.",
    }
    for user, words in said.items():
        assert (await s.ask(pressed(s, "ack", user)))["content"] == words
        assert (await s.ask(status_command(user)))["content"] == words
