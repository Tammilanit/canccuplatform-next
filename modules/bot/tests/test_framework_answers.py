"""The framework's answers when something is off (#888): a key per module call, a reply that
cannot be built says "failed" instead of leaving "thinking…", and nothing over HTTP before the
first callback (contracts/bot.md: a form-first command answers with the form at once)."""

from __future__ import annotations

import asyncio
import re
from dataclasses import replace
from typing import Any

from conftest import NOW
from lanstage_kit import tenant_scope
from test_framework import (  # the fixture with its helpers
    CREW,
    KEY,
    World,
    command,
    interactions_with,
    member,
    world,
)
from trial import FLAG, TRIAL, name_form

from lanstage_bot.components import ComponentKeys
from lanstage_bot.framework import Button, Context, Reply
from lanstage_bot.interactions import Interactions
from lanstage_bot.texts import text

__all__ = ["world"]


async def twice(c: Context) -> Reply:
    for said in ("a", "b"):
        await c.act("moments", "POST", "/api/moments/announcements", {"text": said})
    return Reply("done")


async def unbuildable(c: Context) -> Reply:
    return Reply("x", buttons=[Button("No step")])  # a non-link button needs a step


class ColdLook:
    """A look with nothing kept: reading it would go to tenants and theming."""

    def cached(self, tenant: str) -> Any:
        return None

    async def of(self, ctx: Any) -> Any:
        raise AssertionError("an HTTP read before the first callback")


async def run(w: World, data: dict[str, Any], interactions: Interactions) -> None:
    with tenant_scope("ev-a"):
        await interactions("INTERACTION_CREATE", data)
        await interactions.settled()


def cold(w: World, **changes: Any) -> Interactions:
    started = interactions_with(w, replace(TRIAL, **changes) if changes else TRIAL)
    started._d = replace(started._d, look=ColdLook())
    return started


async def test_each_module_call_has_its_own_idempotency_key(world: World) -> None:
    data = command("announce", {"text": "x"}, user=CREW)
    await run(world, data, interactions_with(world, replace(TRIAL, run=twice)))
    keys = [c.headers["idempotency-key"] for c in world.outside.module_calls]
    assert len(keys) == 2 and len(set(keys)) == 2
    for key in keys:  # moments' and pizza's rule for a key
        assert key.startswith(data["id"]) and re.fullmatch(r"[A-Za-z0-9_-]{8,64}", key)


async def test_a_reply_that_cannot_be_built_says_it_failed(world: World) -> None:
    await run(world, command("status"), interactions_with(world, replace(TRIAL, run=unbuildable)))
    assert world.shown["content"] == text("answer.failed", "en")
    assert world.shown["components"] == []


async def test_a_slash_form_opens_with_a_cold_look(world: World) -> None:
    await run(world, command("status"), cold(world, run=None, form=name_form))
    [modal] = world.answers
    assert modal["type"] == 9 and modal["data"]["title"] == "Register with a name"


async def test_a_button_form_opens_with_a_cold_look(world: World) -> None:
    custom_id = ComponentKeys.from_service_key(KEY).make("ev-a", "trial", "rename", "s7", NOW)
    click = {**member(), "type": 3, "data": {"custom_id": custom_id, "component_type": 2}}
    await run(world, click, cold(world))
    [modal] = world.answers
    assert modal["type"] == 9


async def test_a_feature_that_is_off_names_this_event_with_a_cold_look(world: World) -> None:
    world.env.contexts["ev-a"]["flags"] = {FLAG: False}
    await run(world, command("status"), cold(world))
    [said] = world.answers
    off = text("answer.feature_off", "en", command="/trial", event="this event")
    assert said["data"]["content"] == off


async def test_a_slow_command_does_not_hold_the_next_interaction(world: World) -> None:
    """The gateway reads the next interaction while a handler runs: both are deferred at once."""
    world.outside.slow = True
    interactions = world.interactions()
    first = command("announce", {"text": "slow"}, user=CREW)
    second = command("status")
    with tenant_scope("ev-a"):
        await interactions("INTERACTION_CREATE", first)
        await asyncio.sleep(0.05)  # the first one's handler is inside its module call now
        assert world.outside.module_calls and not world.env.discord.interaction_edits
        await interactions("INTERACTION_CREATE", second)
        await asyncio.sleep(0.05)
    assert [a["type"] for a in world.answers] == [5, 5]
    await interactions.settled()
