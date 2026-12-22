"""Alerts in Discord (#1303), the review's follow-ups (#1417): the role only on the incident's
first post, no event of an incident lost to a race, a refusal given back to admin for sure."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import replace
from typing import Any

import httpx
import pytest
from conftest import NOW, Env
from lanstage_kit import Event, ServiceIdentity
from test_alerts_discord import ACKED, OPENED, ROLE, alerting
from test_framework import BOT_ADMIN, KEY

from lanstage_bot import alert_posts
from lanstage_bot.alert_admin import AlertAdmin
from lanstage_bot.framework import Unreachable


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


class Missed:
    """A connection whose first read comes before another container's insert of the incident
    commits: `FOR UPDATE` finds no row to lock, so both containers insert."""

    def __init__(self, conn: Any) -> None:
        self._conn = conn
        self._missed = False

    async def fetchrow(self, *args: Any) -> Any:
        if not self._missed:
            self._missed = True
            return None
        return await self._conn.fetchrow(*args)

    def __getattr__(self, name: str) -> Any:
        return getattr(self._conn, name)


class Racing:
    def __init__(self, db: Any) -> None:
        self._db = db

    @asynccontextmanager
    async def tenant(self, tenant: str) -> AsyncIterator[Any]:
        async with self._db.tenant(tenant) as conn:
            yield Missed(conn)


async def test_two_first_events_of_a_new_incident_recorded_at_once_are_both_kept(
    env: Env,
) -> None:
    a = await alerting(env)
    await a.hear("admin.alert.opened", OPENED)
    acked = Event("e2", "admin.alert.acked", 1, NOW.isoformat(), "admin", ACKED, tenant="ev-a")
    await alert_posts.record(replace(a.d, db=Racing(a.d.db)), acked)  # type: ignore[arg-type]
    [post] = await alert_posts.waiting(a.d, "ev-a")
    assert [i["event_id"] for i in post.pending] == ["e1", "e2"]
    assert post.view.get("acked")


async def test_a_refusal_stays_queued_until_admin_takes_it_back(env: Env) -> None:
    """A release admin missed would leave the delivery the bot's for good: the webhook never
    carries it and Health counts it delivered. It is given back again on the next tick."""
    a = await alerting(env)
    del env.discord.guilds[next(iter(env.discord.guilds))].channels[a.channel]
    given_back = a.admin.release

    async def missed(scope: str | None, event_id: str) -> None:
        raise Unreachable()

    a.admin.release = missed  # type: ignore[method-assign]
    await a.hear("admin.alert.opened", OPENED)
    await a.tick()
    [row] = await env.fetch("ev-a", "SELECT pending FROM bot_alert_posts")
    assert row["pending"] != "[]"
    a.admin.release = given_back  # type: ignore[method-assign]
    await a.tick()
    assert a.admin.released == [("ev-a", "e1")]
    [row] = await env.fetch("ev-a", "SELECT pending FROM bot_alert_posts")
    assert row["pending"] == "[]"


def admin_answering(answer: httpx.Response | None) -> AlertAdmin:
    def reply(request: httpx.Request) -> httpx.Response:
        if answer is None:
            raise httpx.ConnectError("refused", request=request)
        return answer

    http = httpx.AsyncClient(transport=httpx.MockTransport(reply))
    return AlertAdmin("http://admin", ServiceIdentity("bot", KEY), BOT_ADMIN, http)


@pytest.mark.parametrize("answer", [None, httpx.Response(503), httpx.Response(403)])
async def test_a_release_admin_did_not_take_raises(answer: httpx.Response | None) -> None:
    with pytest.raises(Unreachable):
        await admin_answering(answer).release("ev-a", "e1")


async def test_a_release_admin_took_returns() -> None:
    await admin_answering(httpx.Response(204)).release("ev-a", "e1")
