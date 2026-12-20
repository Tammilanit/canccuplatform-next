"""`/announce` (U3 of the step 6 plan; mockup 08): the form at once, a private preview with the
level and where it goes, Send through Moments' API as the person; Back, the level and "Open the
composer"; a draft only its writer can send."""

from __future__ import annotations

import json
import logging
from collections.abc import Iterator
from typing import Any

import httpx
import pytest
from conftest import Env
from crew import CREW, PLAYER, World, buttons, click, make_world, slash, submit
from lanstage_kit import create_logger
from logs import kept_session_handlers
from test_framework import HOST

from lanstage_bot import colors

PREVIEW = "/api/moments/announcements/preview"
SEND = "/api/moments/announcements"
RIGHT = "moments.announce"


def previewed(request: httpx.Request) -> httpx.Response:
    sent = json.loads(request.read())
    return httpx.Response(
        200,
        json={
            "title": sent["title"],
            "body": sent["body"],
            "regions": ["rail", "ticker"],
            "line": f"{sent['title']} · {sent['body']}",
            "push": {"title": sent["title"], "body": sent["body"], "urgent": False},
            "discord": {"text": sent["title"]},
            "zones": [],
        },
    )


@pytest.fixture
def world(env: Env) -> World:
    w = make_world(env)
    w.outside.rights[CREW] = {RIGHT}
    w.outside.on("moments", "POST", PREVIEW, RIGHT, previewed)
    w.outside.on("moments", "POST", SEND, RIGHT, {"id": "a1", "title": "Match 3 starts at 20:30"})
    return w


async def write(world: World, **who: Any) -> dict[str, Any]:
    """`/announce`, then the form sent: the preview as the person sees it."""
    await world.run(slash("announce", **who))
    form = world.answers[-1]
    values = {"title": "Match 3 starts at 20:30", "body": "Teams to the stage, please."}
    await world.run(submit(form["data"]["custom_id"], values, **who))
    return world.shown


async def test_the_form_opens_at_once_without_a_call(world: World) -> None:
    await world.run(slash("announce", user=CREW))
    [form] = world.answers
    assert form["type"] == 9 and form["data"]["title"] == "Announce to Demo Event"
    fields = [row["components"][0] for row in form["data"]["components"]]
    assert [(f["custom_id"], f["max_length"], f["style"]) for f in fields] == [
        ("title", 60, 1),
        ("body", 140, 2),
    ]
    assert world.outside.calls == []


async def test_the_preview_says_what_goes_out_and_where(world: World) -> None:
    shown = await write(world, user=CREW)
    assert world.text == (
        "Ready to send. This is what goes out:\nLevel: Info\n"
        "Match 3 starts at 20:30\nTeams to the stage, please.\n"
        "Screens: all zones, info · Ticker · Discord · Push"
    )
    assert list(buttons(shown)) == [
        "Info",
        "Important",
        "Urgent",
        "Send now",
        "Back",
        "Open the composer",
    ]
    assert buttons(shown)["Open the composer"]["url"] == f"https://{HOST}/moments/announce"
    [sent] = world.outside.bodies("moments", "POST", PREVIEW)
    assert sent == {
        "title": "Match 3 starts at 20:30",
        "body": "Teams to the stage, please.",
        "level": "info",
        "channels": {"screen": True, "ticker": True, "discord": True, "push": True},
        "zones": [],
        "when": {"mode": "now"},
    }
    assert world.outside.bodies("moments", "POST", SEND) == []  # a preview saves nothing


async def test_send_now_sends_through_moments_once_with_the_level(world: World) -> None:
    shown = await write(world, user=CREW)
    await world.run(click(buttons(shown)["Urgent"]["custom_id"], user=CREW))
    assert "Level: Urgent" in world.text
    data = click(buttons(world.shown)["Send now"]["custom_id"], user=CREW)
    await world.run(data)
    [sent] = world.outside.bodies("moments", "POST", SEND)
    assert sent["level"] == "urgent" and sent["title"] == "Match 3 starts at 20:30"
    [call] = [c for c in world.outside.calls if c.url.path == SEND]
    assert call.headers["idempotency-key"] == f"{data['id']}-1"
    assert world.shown["content"] == (
        "Sent to Demo Event: “Match 3 starts at 20:30”. Edit or withdraw it in the composer."
    )


async def test_the_preview_takes_the_colour_the_post_will_have(world: World) -> None:
    """The preview's bar is the level's, from the one table the post uses (D3)."""
    shown = await write(world, user=CREW)
    info = shown["embeds"][0].get("color")
    assert info not in (colors.AMBER, colors.RED)  # Info keeps the event's colour
    for level, color in (("Important", colors.AMBER), ("Urgent", colors.RED)):
        await world.run(click(buttons(world.shown)[level]["custom_id"], user=CREW))
        assert world.shown["embeds"][0]["color"] == color


async def test_back_opens_the_form_again_with_the_draft(world: World) -> None:
    shown = await write(world, user=CREW)
    await world.run(click(buttons(shown)["Back"]["custom_id"], user=CREW))
    form = world.answers[-1]
    assert form["type"] == 9
    values = [row["components"][0]["value"] for row in form["data"]["components"]]
    assert values == ["Match 3 starts at 20:30", "Teams to the stage, please."]


async def test_back_keeps_the_level_picked(world: World) -> None:
    shown = await write(world, user=CREW)
    await world.run(click(buttons(shown)["Urgent"]["custom_id"], user=CREW))
    await world.run(click(buttons(world.shown)["Back"]["custom_id"], user=CREW))
    form = world.answers[-1]["data"]["custom_id"]
    values = {"title": "Match 3 starts at 20:45", "body": "Teams to the stage, please."}
    await world.run(submit(form, values, message=True, user=CREW))
    assert "Level: Urgent" in world.text
    assert world.outside.bodies("moments", "POST", PREVIEW)[-1]["level"] == "urgent"


async def test_the_preview_drops_foreign_links_as_the_post_does(world: World) -> None:
    await world.run(slash("announce", user=CREW))
    form = world.answers[-1]["data"]["custom_id"]
    values = {"title": "See https://evil.example.net", "body": f"Or https://{HOST}/hub and x"}
    await world.run(submit(form, values, user=CREW))
    [embed] = world.shown["embeds"]
    assert "evil.example.net" not in embed["title"] + embed["description"]
    assert f"https://{HOST}/hub" in embed["description"]


async def test_a_draft_is_its_writers_only(world: World) -> None:
    shown = await write(world, user=CREW)
    world.outside.rights[PLAYER] = {RIGHT}
    await world.run(click(buttons(shown)["Send now"]["custom_id"], user=PLAYER))
    assert world.shown["content"] == "This draft is old. Run /announce again."
    assert world.outside.bodies("moments", "POST", SEND) == []


async def test_someone_without_the_right_is_told_in_words(world: World) -> None:
    await write(world)
    assert world.shown["content"] == (
        "You need the Announce right for /announce. Ask an event admin."
    )


async def test_moments_refusing_the_text_says_how_to_fix_it(world: World) -> None:
    refused = {"error": {"code": "invalid_request", "message": "unknown placeholder"}}
    world.outside.on("moments", "POST", PREVIEW, RIGHT, lambda r: httpx.Response(400, json=refused))
    await write(world, user=CREW)
    assert world.shown["content"].startswith("Moments did not take that text")


async def test_the_forms_submit_is_acknowledged_by_where_it_was_opened(world: World) -> None:
    await world.run(slash("announce", user=CREW))
    form = world.answers[-1]["data"]["custom_id"]
    values = {"title": "T", "body": "B"}
    await world.run(submit(form, values, user=CREW))
    assert world.answers[-1]["type"] == 5  # from a command: a new private message
    shown = world.shown
    await world.run(click(buttons(shown)["Back"]["custom_id"], user=CREW))
    back = world.answers[-1]["data"]["custom_id"]
    await world.run(submit(back, values, message=True, user=CREW))
    assert world.answers[-1]["type"] == 6  # from a button: the same message updates


async def test_two_send_now_clicks_send_one_announcement(world: World) -> None:
    shown = await write(world, user=CREW)
    send = buttons(shown)["Send now"]["custom_id"]
    await world.run(click(send, user=CREW))
    await world.run(click(send, user=CREW))
    assert len(world.outside.bodies("moments", "POST", SEND)) == 1
    assert world.shown["content"] == "This draft is old. Run /announce again."


@pytest.fixture
def production_logging(caplog: pytest.LogCaptureFixture) -> Iterator[pytest.LogCaptureFixture]:
    """The log as the bot's `main` sets it up, read by caplog; the process-wide root logger
    restored after, as the other bot tests share it."""
    root = logging.getLogger()
    held = {name: logging.getLogger(name).level for name in ("", "httpx", "httpcore")}
    access = logging.getLogger("uvicorn.access")
    filters = list(access.filters)
    with kept_session_handlers(caplog):
        create_logger("bot")
        # pytest attaches caplog's handler for the test itself after this, next to the JSON one.
        [json_lines] = root.handlers
        yield caplog
        root.removeHandler(json_lines)
    for name, level in held.items():
        logging.getLogger(name).setLevel(level)
    access.filters[:] = filters


async def test_no_interaction_token_reaches_the_log(
    world: World, production_logging: pytest.LogCaptureFixture
) -> None:
    shown = await write(world, user=CREW)
    await world.run(click(buttons(shown)["Send now"]["custom_id"], user=CREW))
    discord = world.env.discord
    tokens = {token for token, _ in discord.interaction_edits}
    tokens |= {f"tok-{interaction}" for interaction, _ in discord.interaction_answers}
    assert len(tokens) == 3  # /announce, the form, Send now: each answered with its token
    # The happy path may log nothing itself; a marker proves the INFO log is live and read.
    logging.getLogger("lanstage_bot.main").info("log is live")
    logged = [f"{r.getMessage()} {r.__dict__}" for r in production_logging.records]
    assert any("log is live" in line for line in logged)
    assert [t for t in tokens if any(t in line for line in logged)] == []
