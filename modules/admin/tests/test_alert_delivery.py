"""Who carries an alert to Discord (#1303; contracts/admin.md, Delivery): every event the engine
marks `deliver` is kept before the bus has it; the bot claims it first; after a minute the
webhook fallback takes what the bot left (E1), with the same words and an "Open in admin" link;
without a route it is "not delivered" and tried again every 5 minutes, the recovery too (E2); at
most 10 new messages per audience in 10 minutes, then one digest (O3)."""

from __future__ import annotations

import json
from dataclasses import replace
from datetime import timedelta
from typing import Any

import httpx
import pytest
from conftest import SERVICE_KEY, START, World
from lanstage_kit import ServiceIdentity, TenantsUnavailable

from lanstage_admin.alert_delivery import RETRY, WAIT, Delivery, MemoryDeliveryStore
from lanstage_admin.alert_engine import AlertEngine
from lanstage_admin.alert_rules import Incident
from lanstage_admin.alert_store import MemoryAlertStore
from lanstage_admin.alert_webhook import Fallback

HOOK = "https://discord.com/api/webhooks/123456789012345678/" + "t" * 40


def dark(n: int = 1) -> Incident:
    return Incident(
        f"inc{n}",
        f"screen:dev{n}",
        "screen_dark",
        "down",
        f"Screen dev{n} in Lobby",
        "event",
        START,
        timeline=({"at": START.isoformat(), "what": "opened"},),
    )


def envelope(engine: AlertEngine, inc: Incident, type_: str, deliver: bool) -> dict[str, Any]:
    data = {"id": inc.id, "kind": inc.kind, "state": inc.state, "deliver": deliver}
    return engine._envelope("demo", type_, data)


async def queue(
    world: World, inc: Incident, type_: str = "admin.alert.opened", deliver: bool = True
) -> str:
    engine = world.alerts
    assert engine is not None
    env = envelope(engine, inc, type_, deliver)
    await engine.store.save("demo", [replace(inc, outbox=(env,))])
    await engine._flush("demo")
    return str(env["id"])


def bot(caller: str = "bot") -> dict[str, str]:
    return ServiceIdentity(caller, SERVICE_KEY).headers("admin")


class Hook:
    """Discord's webhook endpoint: what was posted and edited, and what it answers."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, str, dict[str, Any]]] = []
        self.status = 200

    def handler(self, request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        self.calls.append((request.method, str(request.url), body))
        if self.status != 200:
            return httpx.Response(self.status, json={"message": "no"})
        return httpx.Response(200, json={"id": f"m{len(self.calls)}"})


def fallback(world: World, hook: Hook, url: str | None = HOOK) -> Fallback:
    engine = world.alerts
    assert engine is not None

    async def url_of(scope: object) -> str | None:
        return url

    async def link_of(scope: object, incident_id: str) -> str:
        return f"https://demo.example.test/admin/health-view/incidents/{incident_id}"

    engine.fallback = Fallback(
        engine.deliveries,
        engine.store.incident,
        url_of,
        link_of,
        httpx.AsyncClient(transport=httpx.MockTransport(hook.handler)),
        lambda: world.clock[0],
        discord_of,
    )
    return engine.fallback


async def discord_of(user_id: str) -> str | None:
    return {"u_two": "100000000000000902"}.get(user_id)


async def test_a_deliverable_event_is_kept_before_the_bus_and_others_are_not(world: World) -> None:
    kept = await queue(world, dark(1))
    await queue(world, dark(2), deliver=False)
    store = world.alerts.deliveries  # type: ignore[union-attr]
    assert isinstance(store, MemoryDeliveryStore)
    assert [r.event_id for r in store.rows["demo"].values()] == [kept]
    sent = [json.loads(c.fields["event"]) for c in world.streams.calls]
    assert kept in {e["id"] for e in sent}


async def test_only_the_bot_claims_and_a_claim_holds_once(world: World) -> None:
    event_id = await queue(world, dark())
    path = f"/internal/admin/alerts/deliveries/{event_id}/claim?tenant_id=demo"
    refused = await world.internal.post(path, headers=bot("screen"))
    assert refused.status_code == 403 and refused.json()["error"]["code"] == "service_forbidden"
    assert (await world.internal.post(path, headers=bot())).json() == {"claimed": True}
    assert (await world.internal.post(path, headers=bot())).json() == {"claimed": True}
    # One admin does not hold (an older stack's event) is the bot's to carry.
    unknown = "/internal/admin/alerts/deliveries/nope/claim?tenant_id=demo"
    assert (await world.internal.post(unknown, headers=bot())).json() == {"claimed": True}
    other = f"/internal/admin/alerts/deliveries/{event_id}/claim?tenant_id=other"
    assert (await world.internal.post(other, headers=bot())).json() == {"claimed": True}
    hook = Hook()
    fallback(world, hook)
    world.clock[0] = START + WAIT * 2
    await world.alerts._flush("demo")  # type: ignore[union-attr]
    assert hook.calls == []  # the bot's: the webhook leaves it


async def test_the_webhook_takes_what_the_bot_left_after_a_minute(world: World) -> None:
    hook = Hook()
    fallback(world, hook)
    event_id = await queue(world, dark())
    assert hook.calls == []
    world.clock[0] = START + WAIT
    await world.alerts._flush("demo")  # type: ignore[union-attr]
    [(method, url, body)] = hook.calls
    assert method == "POST" and url.startswith(HOOK) and "with_components=true" in url
    assert "wait=true" in url and body["allowed_mentions"] == {"parse": []}
    assert body["embeds"][0]["title"] == "Screen dev1 in Lobby is dark"
    [[button]] = [row["components"] for row in body["components"]]
    assert button["style"] == 5 and button["label"] == "Open in admin"
    assert button["url"].endswith("/admin/health-view/incidents/inc1")
    claim = f"/internal/admin/alerts/deliveries/{event_id}/claim?tenant_id=demo"
    assert (await world.internal.post(claim, headers=bot())).json() == {"claimed": False}


async def test_no_route_is_not_delivered_and_tried_again_every_5_minutes(world: World) -> None:
    hook = Hook()
    fallback(world, hook, url=None)
    await queue(world, dark())
    world.clock[0] = START + WAIT
    await world.alerts._flush("demo")  # type: ignore[union-attr]
    owner_view = await world.alerts.deliveries.newest("demo", ["inc1"])  # type: ignore[union-attr]
    assert owner_view["inc1"].state == "failed"
    fallback(world, hook)
    hook.status = 500
    world.clock[0] = START + WAIT + RETRY
    await world.alerts._flush("demo")  # type: ignore[union-attr]
    assert len(hook.calls) == 1  # Discord refused: failed again
    hook.status = 200
    world.clock[0] = START + WAIT + RETRY + timedelta(minutes=4)
    await world.alerts._flush("demo")  # type: ignore[union-attr]
    assert len(hook.calls) == 1
    world.clock[0] = START + WAIT + RETRY * 2
    await world.alerts._flush("demo")  # type: ignore[union-attr]
    assert len(hook.calls) == 2
    newest = await world.alerts.deliveries.newest("demo", ["inc1"])  # type: ignore[union-attr]
    assert newest["inc1"].state == "webhook"


async def test_an_error_after_the_take_is_not_delivered_and_tried_again(world: World) -> None:
    hook = Hook()
    carrier = fallback(world, hook)
    real = carrier._link_of
    failures = [TenantsUnavailable("tenants is down")]

    async def flaky(scope: object, incident_id: str) -> str | None:
        if failures:
            raise failures.pop()
        return await real(scope, incident_id)  # type: ignore[arg-type]

    carrier._link_of = flaky
    await queue(world, dark())
    world.clock[0] = START + WAIT
    await world.alerts._flush("demo")  # type: ignore[union-attr]
    newest = await world.alerts.deliveries.newest("demo", ["inc1"])  # type: ignore[union-attr]
    assert newest["inc1"].state == "failed" and newest["inc1"].sent_at is None
    assert newest["inc1"].next_at == START + WAIT + RETRY
    assert hook.calls == []
    world.clock[0] = START + WAIT + RETRY
    await world.alerts._flush("demo")  # type: ignore[union-attr]
    assert len(hook.calls) == 1
    newest = await world.alerts.deliveries.newest("demo", ["inc1"])  # type: ignore[union-attr]
    assert newest["inc1"].state == "webhook" and newest["inc1"].sent_at is not None


async def test_the_platform_s_trouble_never_holds_the_events_alerts(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    hook = Hook()
    fallback(world, hook)
    await queue(world, dark())
    engine = world.alerts
    assert engine is not None
    real = engine.store.pending

    async def pending(scope: str | None) -> list[Incident]:
        if scope is None:
            raise RuntimeError("the platform's alerts are unreadable")
        return await real(scope)

    monkeypatch.setattr(engine.store, "pending", pending)
    world.clock[0] = START + WAIT
    await engine.tick(None)
    assert len(hook.calls) == 1  # the event's delivery still went out


async def test_the_recovery_edits_the_webhook_s_message_and_a_released_one_goes_at_once(
    world: World,
) -> None:
    hook = Hook()
    fallback(world, hook)
    await queue(world, dark())
    world.clock[0] = START + WAIT
    await world.alerts._flush("demo")  # type: ignore[union-attr]
    closed = replace(dark(), closed_at=START + timedelta(minutes=12), rev=1)
    recovered = await queue(world, closed, "admin.alert.recovered")
    claim = f"/internal/admin/alerts/deliveries/{recovered}"
    assert (await world.internal.post(f"{claim}/claim?tenant_id=demo", headers=bot())).status_code
    gave_back = await world.internal.post(f"{claim}/release?tenant_id=demo", headers=bot())
    assert gave_back.status_code == 204
    await world.alerts._flush("demo")  # type: ignore[union-attr]
    method, url, body = hook.calls[-1]
    assert method == "PATCH" and "/messages/m1" in url
    assert body["embeds"][0]["description"] == "Back after 12 min. Nothing more to do."


async def test_past_ten_new_messages_one_digest_counts_the_rest(world: World) -> None:
    hook = Hook()
    fallback(world, hook)
    for n in range(1, 13):
        await queue(world, dark(n))
    world.clock[0] = START + WAIT
    await world.alerts._flush("demo")  # type: ignore[union-attr]
    posts = [c for c in hook.calls if c[0] == "POST"]
    assert len(posts) == 11
    assert posts[-1][2]["embeds"][0]["description"].startswith("1 more alert in the last 10 min")
    method, url, body = hook.calls[-1]
    assert method == "PATCH" and "/messages/m11" in url
    assert body["embeds"][0]["description"].startswith("2 more alerts")


async def test_the_incidents_api_says_not_delivered(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    from conftest import owner_and_member

    owner, _ = await owner_and_member(world, caplog)
    hook = Hook()
    fallback(world, hook, url=None)
    await queue(world, dark())
    r = await world.browser(owner).get("/api/admin/incidents/inc1")
    assert r.json()["delivery"] == "waiting"
    world.clock[0] = START + WAIT
    await world.alerts._flush("demo")  # type: ignore[union-attr]
    [listed] = (await world.browser(owner).get("/api/admin/incidents")).json()["incidents"]
    assert listed["delivery"] == "not_delivered"


def test_a_platform_delivery_is_kept_apart() -> None:
    engine = AlertEngine(MemoryAlertStore(), None, None, None, None, lambda: START)  # type: ignore[arg-type]
    row = Delivery.of({"id": "e1", "type": "admin.alert.opened", "data": {"id": "p1"}}, START)
    assert row.incident_id == "p1" and row.state == "waiting"
    assert isinstance(engine.deliveries, MemoryDeliveryStore)


async def test_the_webhook_says_who_acked_and_that_it_is_back(world: World) -> None:
    hook = Hook()
    fallback(world, hook)
    closed = START + timedelta(minutes=12)
    inc = replace(dark(), acked_at=START, acked_by="u_two", closed_at=closed)
    await queue(world, inc, "admin.alert.recovered")
    world.clock[0] = START + WAIT
    await world.alerts._flush("demo")  # type: ignore[union-attr]
    [(_, _, body)] = hook.calls
    [shown] = body["embeds"]
    assert shown["title"] == "Screen dev1 in Lobby is back"
    assert shown["description"].endswith("Acked by <@100000000000000902>.")


async def test_a_deleted_digest_is_replaced_once_and_the_new_one_counts_on(world: World) -> None:
    """The cap edits the newest digest: after the first is deleted in Discord, its 404 posts one
    new digest, and the next alerts count on that one instead of posting a digest each."""
    hook = Hook()
    fallback(world, hook)
    for n in range(1, 12):
        await queue(world, dark(n))
    world.clock[0] = START + WAIT
    await world.alerts._flush("demo")  # type: ignore[union-attr]
    gone = {"m11"}  # the first digest
    base = hook.handler

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "PATCH" and request.url.path.rsplit("/", 1)[-1] in gone:
            hook.calls.append((request.method, str(request.url), json.loads(request.content)))
            return httpx.Response(404, json={"message": "Unknown Message"})
        return base(request)

    hook.handler = handler  # type: ignore[method-assign]
    fallback(world, hook)
    for n, minutes in ((12, 2), (13, 3), (14, 4)):
        await queue(world, dark(n))
        world.clock[0] = START + WAIT * minutes
        await world.alerts._flush("demo")  # type: ignore[union-attr]
    digests = [c for c in hook.calls if c[0] == "POST" and "more alert" in str(c[2])]
    assert len(digests) == 2
    method, url, body = hook.calls[-1]
    assert method == "PATCH" and "/messages/m11" not in url
    assert body["embeds"][0]["description"].startswith("3 more alerts")
