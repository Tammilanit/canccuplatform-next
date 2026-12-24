"""The large event's size (O2 A, O3 A of the App track's plan; #1558): 2,000 browsers subscribed,
and the fake push service, which decrypts every push and checks its VAPID signature. One
event-wide alert reaches all of them within 60 s; the hourly cap and quiet hours still hold at
that size; and the bell page answers faster than 2,000 visible phones read it (D6 A: once a
minute each). The numbers are printed (pytest -s) for the PR body."""

from __future__ import annotations

import hashlib
import json
import secrets
import time
from datetime import timedelta

from conftest import Env
from topics import reminder, schedule

from lanstage_notify import delivery
from lanstage_notify.subscriptions import keys_aad

PHONES = 2000
CAPPED = 200
FAN_OUT_SECONDS = 60
READS = 200
BATCH = 100  # deliver()'s batch


async def alert(env: Env, title: str, item: str, event_id: str) -> int:
    """The consumer's inline send, then the sender loop's next tick; how many the consumer sent.
    The loop runs every 5 s, so the tick stands for the first few seconds after the alert."""
    env.push.received.clear()
    await env.emit("ev-a", "agenda.reminder.triggered", reminder(id=item, title=title), id=event_id)
    inline = len(env.push.received)
    await delivery.tick(env.deps)
    return inline


async def subscribe_many(env: Env) -> list[tuple[str, str]]:
    """PHONES guest subscriptions as subscribe writes them; (id, token) of each."""
    rows, made = [], []
    for i in range(PHONES):
        browser = env.push.browser(f"p{i}")
        sub_id, token = f"s{i:04d}", secrets.token_urlsafe(32)
        keys = browser.subscription()["keys"]
        sealed = env.deps.secrets.seal(json.dumps(keys), keys_aad("ev-a", sub_id))
        rows.append((sub_id, hashlib.sha256(token.encode()).hexdigest(), browser.endpoint, sealed))
        made.append((sub_id, token))
    async with env.db.tenant("ev-a") as conn:
        await conn.executemany(
            "INSERT INTO notify_subscriptions (id, user_id, token_hash, endpoint, keys_sealed,"
            " preferences, created_at, device) VALUES ($1, NULL, $2, $3, $4, '{}', $5, 'phone')",
            [(*r, env.clock[0]) for r in rows],
        )
    return made


async def counts(env: Env, notification_title: str) -> dict[str, int]:
    async with env.db.tenant("ev-a") as conn:
        rows = await conn.fetch(
            "SELECT d.status, count(*) AS n FROM notify_deliveries d"
            " JOIN notify_notifications n ON n.id = d.notification_id"
            " WHERE n.title LIKE $1 GROUP BY d.status",
            f"{notification_title}%",
        )
    return {r["status"]: r["n"] for r in rows}


async def test_one_alert_reaches_2000_phones_within_a_minute_and_the_rules_hold(env: Env) -> None:
    await env.register(schedule())
    made = await subscribe_many(env)

    started = time.monotonic()
    inline = await alert(env, "First", "it1", "e1")
    fan_out = time.monotonic() - started
    # The consumer sends a bounded number of batches itself, so one large alert does not hold
    # every other event's notifications; the sender loop sends the rest.
    assert inline == delivery.INLINE_PASSES * BATCH < PHONES
    assert len(env.push.received) == PHONES
    assert len({r.endpoint for r in env.push.received}) == PHONES
    assert fan_out < FAN_OUT_SECONDS
    assert await counts(env, "First") == {"sent": PHONES}

    # The cap: 200 phones already had 6 this hour (the first alert and 5 more): the next one is
    # not pushed to them, and stays in their news.
    earlier = env.clock[0] - timedelta(minutes=10)
    async with env.db.tenant("ev-a") as conn:
        for n in range(5):
            await conn.execute(
                "INSERT INTO notify_notifications (id, topic, part, audience, title, body,"
                " channels, source_event_id, created_at, expires_at) VALUES ($1, 'schedule',"
                " 'event', 'public', 'Earlier', '', '{push}', $1, $2, $3)",
                f"earlier{n}",
                earlier,
                env.clock[0] + timedelta(hours=1),
            )
        await conn.executemany(
            "INSERT INTO notify_deliveries (notification_id, recipient, channel, subscription_id,"
            " status, created_at, done_at) VALUES ($1, $2, 'push', $3, 'sent', $4, $4)",
            [
                (f"earlier{n}", f"sub:{sub_id}", sub_id, earlier)
                for sub_id, _ in made[:CAPPED]
                for n in range(5)
            ],
        )
    await alert(env, "Second", "it2", "e2")
    assert len(env.push.received) == PHONES - CAPPED
    assert await counts(env, "Second") == {"sent": PHONES - CAPPED, "capped": CAPPED}

    # Quiet hours: nothing that is not urgent goes out while they run.
    async with env.db.tenant("ev-a") as conn:
        await conn.execute(
            "INSERT INTO notify_quiet_hours (item_id, visibility, status, starts_at, ends_at)"
            " VALUES ('q1', 'public', 'scheduled', $1, $2)",
            env.clock[0] - timedelta(minutes=5),
            env.clock[0] + timedelta(hours=6),
        )
    await alert(env, "Third", "it3", "e3")
    assert env.push.received == []
    assert await counts(env, "Third") == {"held": PHONES}

    # O2: the bell page as the phones read it, each with its own token.
    started = time.monotonic()
    async with env.client() as c:
        for sub_id, token in made[:READS]:
            r = await c.get("/news", headers={"authorization": f"Bearer {token}"})
            assert r.status_code == 200 and f'data-subscription="{sub_id}"' in r.text
    per_second = READS / (time.monotonic() - started)
    needed = PHONES / 60
    print(
        f"\nO3: {PHONES} phones, one event-wide alert pushed to all in {fan_out:.1f} s;"
        f" cap held for {CAPPED}, quiet hours held all {PHONES}."
        f"\nO2: the bell page read {per_second:.0f} times a second in one process;"
        f" {PHONES} visible phones read it {needed:.0f} times a second."
    )
    assert per_second > needed
