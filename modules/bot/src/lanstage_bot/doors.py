"""The attendees' commands (U1 of the step 6 plan; mockup 07): each a door to the page that does
the job. `/food` and `/now` read as the person, so they see what the page would show them (their
own pizzas, the run of show's items for members); `/hub` and `/privacy` only point. Every answer
is private, short, and links to its page with a button."""

from __future__ import annotations

from datetime import datetime
from typing import Any
from urllib.parse import urlencode

from .framework import Button, Command, Context, Reply
from .guard import strip_foreign_links
from .texts import both

LIVE = ("open", "closed", "placed", "arrived")
"""An order not over yet: done and cancelled ones are not food anyone can still get."""


def say(c: Context, key: str, **values: Any) -> str:
    return c.say(f"doors.{key}", **values)


def link(c: Context, label: str, path: str) -> list[Button]:
    url = c.page(path)
    return [] if url is None else [Button(say(c, label), url=url, style="link")]


def _state(c: Context, order: dict[str, Any]) -> str:
    state = order.get("state")
    if state == "open":
        return say(c, "open", time=c.hhmm(order.get("closes_at")))
    if state == "placed":
        at = order.get("estimate_at")
        return say(c, "placed", time=c.hhmm(at)) if at else say(c, "placed_no_time")
    return say(c, "arrived" if state == "arrived" else "closed")


def _order(c: Context, order: dict[str, Any]) -> list[str]:
    """One order in three short lines (390 px: one fact per line). The pizzeria and the holder
    are other people's words: no link off the event's hosts."""
    pizzeria = strip_foreign_links(str((order.get("pizzeria") or {}).get("name") or ""), c.hosts)
    lines = [f"**{say(c, 'order', seq=order.get('seq'), pizzeria=pizzeria)}** · {_state(c, order)}"]
    facts = [say(c, "count", n=order.get("pizza_count", 0))]
    holder = (order.get("holder") or {}).get("name")
    if holder:
        facts.append(say(c, "held", name=strip_foreign_links(str(holder), c.hosts)))
    lines.append(" · ".join(facts))
    mine = len(order.get("mine") or [])
    if mine:
        lines.append(say(c, "mine", n=mine))
    return lines


async def food(c: Context) -> Reply:
    answer = await c.act("pizza", "GET", "/api/pizza/orders", None)
    orders = [o for o in (answer or {}).get("orders") or [] if o.get("state") in LIVE]
    if not orders:
        said = say(c, "no_orders", event=c.event_name)
        return Reply(said, buttons=link(c, "food_page", "/pizza/"))
    text = "\n\n".join("\n".join(_order(c, o)) for o in orders)
    embed = {"title": say(c, "food_title", event=c.event_name), "description": text}
    buttons: list[Button] = []
    joinable = next((o for o in orders if o.get("state") == "open"), None)
    if joinable is not None:
        buttons += link(c, "add", f"/pizza/orders/{joinable['id']}/add")
    mine = next((o for o in orders if o.get("mine")), None)
    if mine is not None:
        buttons += link(c, "my_order", f"/pizza/orders/{mine['id']}")
    return Reply(embeds=[embed], buttons=buttons or link(c, "food_page", "/pizza/"))


def _item(c: Context, item: dict[str, Any], with_time: bool) -> str:
    parts = [strip_foreign_links(str(item.get("title") or ""), c.hosts)]
    if with_time:
        parts.insert(0, c.hhmm(item.get("starts_at")))
    if item.get("location"):
        parts.append(strip_foreign_links(str(item["location"]), c.hosts))
    return " · ".join(p for p in parts if p)


def _start(item: dict[str, Any]) -> datetime | None:
    try:
        return datetime.fromisoformat(str(item.get("starts_at")))
    except ValueError:
        return None


async def _then(c: Context, upcoming: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """What starts after Next (mockup 07's third line): the earliest items to start after it,
    from the run of show as the person sees it. Now and next has no third list, so the items
    from Next's start on are read; those still running then and Next itself are no Then."""
    after = _start(upcoming[0]) if upcoming else None
    if after is None:
        return []
    window = urlencode({"from": upcoming[0]["starts_at"], "include_cancelled": "false"})
    answer = await c.act("agenda", "GET", f"/api/agenda/items?{window}", None) or {}
    later = [(at, i) for i in answer.get("items") or [] if (at := _start(i)) and at > after]
    if not later:
        return []
    first = min(at for at, _ in later)
    return [i for at, i in later if at == first]


async def now(c: Context) -> Reply:
    answer = await c.act("agenda", "GET", "/api/agenda/now", None) or {}
    upcoming = list(answer.get("next") or [])
    lines = [f"{say(c, 'now')} · {_item(c, i, False)}" for i in answer.get("current") or []]
    lines += [f"{say(c, 'next')} · {_item(c, i, True)}" for i in upcoming]
    lines += [f"{say(c, 'then')} · {_item(c, i, True)}" for i in await _then(c, upcoming)]
    buttons = link(c, "run_of_show", "/agenda/")
    if not lines:
        return Reply(say(c, "nothing_on"), buttons=buttons)
    embed = {"title": say(c, "now_title", event=c.event_name), "description": "\n".join(lines)}
    return Reply(embeds=[embed], buttons=buttons)


async def hub(c: Context) -> Reply:
    # The event's front door is its hub; /notify/ is Notify's admin pages (#893).
    return Reply(say(c, "hub"), buttons=link(c, "open_hub", "/"))


async def privacy(c: Context) -> Reply:
    return Reply(
        say(c, "privacy", event=c.event_name), buttons=link(c, "privacy_page", "/notify/privacy")
    )


FOOD = Command(
    name="food",
    flag="pizza.enabled",
    description=both("command.food"),
    run=food,
)
NOW = Command(
    name="now",
    flag=None,
    description=both("command.now"),
    run=now,
)
HUB = Command(
    name="hub",
    flag=None,
    description=both("command.hub"),
    run=hub,
)
PRIVACY = Command(
    name="privacy",
    flag=None,
    description=both("command.privacy"),
    run=privacy,
)
