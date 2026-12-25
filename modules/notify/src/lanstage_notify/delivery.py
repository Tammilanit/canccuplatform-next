"""Who gets a push, and sending pushes and DMs under the hourly cap and quiet hours
(contracts/notify.md, Delivery rules).

The consumer writes one `notify_deliveries` row per phone (`plan`) and per DM (dm.py) inside the
transaction that creates the notification, then sends at once (`deliver`). A loop in every
container (`run`) sends what a failed or crashed run left, and what quiet hours held once they
are over, visiting the events in `notify_delivery_tenants` (plan D7).

`deliver` claims rows with FOR UPDATE SKIP LOCKED and takes the quiet-hours and cap decisions in
one short transaction that marks them `sending`, sends with no transaction open (pushes; the
Discord id reads for DMs), then records the answers. A `sending` row older than LEASE was left by
a crash and is claimed again: sent twice rather than never.
"""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime, timedelta
from typing import Any

from lanstage_kit import tenant_scope

from . import dm, module_off, people, quiet
from .access import is_member
from .config import settings_ready
from .deps import Deps
from .push import GONE
from .subscriptions import keys_aad
from .webpush import payload

log = logging.getLogger("lanstage_notify.delivery")
DEFAULT_CAP = 6
WINDOW = timedelta(minutes=60)
LEASE = timedelta(minutes=5)
# Planners hold it shared until they commit; forgetting an idle event needs it alone, so an event
# is never dropped from the list while a planner's rows are not yet visible.
PLAN_LOCK = "hashtext('notify:deliveries:' || current_setting('lanstage.tenant'))"


async def guests_closed(conn: Any) -> bool:
    """Whether guests' phones get nothing now: the info pages in mode `sign_in`, or the event a
    draft (the kit's check_info_access), as the last request on its hostname saw them."""
    state = await conn.fetchrow("SELECT info_page_mode, status FROM notify_event_state")
    return state is not None and (
        state["info_page_mode"] == "sign_in" or state["status"] == "draft"
    )


async def plan(
    conn: Any, note: dict[str, Any], default: bool, closed_to_guests: bool, now: datetime
) -> int:
    """Rows for every phone the notification may reach; returns how many. `default` is the part's
    push default as the event offers it (config.topic_info), the one subscriptions show."""
    if "push" not in note["channels"]:
        return 0  # the type, the event's configuration or the source left push out
    part = note["part"]
    if part == "personal":
        subs = await conn.fetch(
            "SELECT id, user_id, preferences FROM notify_subscriptions WHERE user_id = $1",
            note["user_id"],
        )
    else:
        subs = await conn.fetch("SELECT id, user_id, preferences FROM notify_subscriptions")
    found = await people.load(conn, [s["user_id"] for s in subs if s["user_id"] is not None])
    rows: list[dm.Row] = []
    for sub in subs:
        user = sub["user_id"]
        if user is None and (note["audience"] != "public" or closed_to_guests):
            continue  # guests get public ones only, and none while the info pages are closed
        if user is not None and note["audience"] == "attendees" and not is_member(user):
            continue
        switch = json.loads(sub["preferences"]).get(note["topic"], {}).get(part, default)
        # The phone and the person both: a guest has only the phone's switches.
        person = found.get(user, people.NOBODY) if user is not None else people.NOBODY
        if not (switch and person.wants(note["topic"], part, "push", default)):
            continue
        recipient = f"user:{user}" if user is not None else f"sub:{sub['id']}"
        rows.append((note["id"], recipient, "push", sub["id"], None, now))
    await queue(conn, rows)
    return len(rows)


async def queue(conn: Any, rows: list[dm.Row]) -> None:
    if not rows:
        return
    await conn.execute(f"SELECT pg_advisory_xact_lock_shared({PLAN_LOCK})")
    await conn.executemany(
        "INSERT INTO notify_deliveries (notification_id, recipient, channel, subscription_id,"
        " reason, created_at) VALUES ($1, $2, $3, $4, $5, $6)",
        rows,
    )
    await conn.execute(
        "INSERT INTO notify_delivery_tenants (tenant_id)"
        " VALUES (current_setting('lanstage.tenant')) ON CONFLICT DO NOTHING"
    )


async def _settings(d: Deps) -> tuple[int, bool]:
    """The event's `hourly_cap` and `dm_fallback`, or their defaults while admin is down."""
    ready = await settings_ready(d.settings)
    cap = d.settings.get("hourly_cap") if ready else None
    if not (isinstance(cap, int) and not isinstance(cap, bool) and 1 <= cap <= 60):
        cap = DEFAULT_CAP
    return cap, event_fallback(d, ready)


async def hourly_cap(d: Deps) -> int:
    """The cap the bell page names, as the sender applies it."""
    return (await _settings(d))[0]


def event_fallback(d: Deps, ready: bool) -> bool:
    return d.settings.get("dm_fallback", True) is not False if ready else True


async def _decide(
    conn: Any, tenant: str, due: list[Any], cap: int, held: bool, now: datetime
) -> tuple[list[Any], list[tuple[int, str]]]:
    """The rows to send now, and the rest with their final status (`held` while quiet hours run,
    for all but urgent ones).

    The cap counts notifications, not rows: a person's phones and channels for one notification
    count once, and rows being sent count as sent. Each recipient's count is read under a lock on
    that recipient, taken in sorted order (no deadlock) and held until the claim commits, so two
    containers cannot both send the cap's last place.
    """
    send: list[Any] = []
    done: list[tuple[int, str]] = []
    counted: dict[str, set[str]] = {}
    for recipient in sorted({r["recipient"] for r in due}):
        await conn.execute(
            "SELECT pg_advisory_xact_lock(hashtext($1))", f"notify:cap:{tenant}:{recipient}"
        )
        rows = await conn.fetch(
            "SELECT DISTINCT notification_id FROM notify_deliveries WHERE recipient = $1"
            " AND status IN ('sent', 'sending') AND done_at > $2",
            recipient,
            now - WINDOW,
        )
        counted[recipient] = {r["notification_id"] for r in rows}
    for row in due:
        seen = counted[row["recipient"]]
        if row["expires_at"] <= now:
            done.append((row["id"], "skipped"))
        elif held and not row["urgent"]:
            done.append((row["id"], "held"))
        elif row["notification_id"] in seen or row["urgent"] or len(seen) < cap:
            seen.add(row["notification_id"])  # urgent ones go over the cap and count toward it
            send.append(row)
        else:
            done.append((row["id"], "capped"))  # it stays in the inbox
    return send, done


async def _claim(
    d: Deps, conn: Any, tenant: str, batch: int, cap: int, now: datetime, bot_on: bool
) -> tuple[list[Any], list[Any], list[str], int]:
    """The pushes to send, each with its subscription's opened keys, the DMs, and the
    notifications of pushes that failed here (for the DM fallback); marks them `sending`."""
    held = await quiet.active(conn, now)
    if not held:
        await quiet.release(conn, now)
    # A recipient who would get both a custom topic's notification and its base's for one source
    # event gets only the custom one (contracts/notify.md, Custom topics), as the inbox's collapse.
    # Both are planned in the consumer's one transaction, so the custom row is there to be seen.
    await conn.execute(
        "UPDATE notify_deliveries b SET status = 'skipped', done_at = $1"
        " FROM notify_notifications bn, notify_deliveries c, notify_notifications cn"
        " WHERE b.status = 'pending' AND bn.tenant_id = b.tenant_id AND bn.id = b.notification_id"
        " AND c.tenant_id = b.tenant_id AND c.recipient = b.recipient AND c.channel = b.channel"
        " AND cn.tenant_id = c.tenant_id AND cn.id = c.notification_id"
        " AND cn.based_on = bn.topic AND cn.source_event_id = bn.source_event_id",
        now,
    )
    # So does a follower of what a topic's event part tells too (the `schedule` topic's followed
    # items, #1556): the phone that gets the personal copy skips the event-wide one. Only a
    # follower's copy (an entity-scoped part's, which names its entity): a user-scoped part's is
    # news of its own, as the tournament's last call, whose two parts are both sent.
    await conn.execute(
        "UPDATE notify_deliveries b SET status = 'skipped', done_at = $1"
        " FROM notify_notifications bn, notify_deliveries c, notify_notifications cn"
        " WHERE b.status = 'pending' AND bn.tenant_id = b.tenant_id AND bn.id = b.notification_id"
        " AND bn.part = 'event' AND c.tenant_id = b.tenant_id AND c.recipient = b.recipient"
        " AND c.channel = b.channel AND c.subscription_id IS NOT DISTINCT FROM b.subscription_id"
        " AND cn.tenant_id = c.tenant_id AND cn.id = c.notification_id AND cn.part = 'personal'"
        " AND cn.entity_id IS NOT NULL"
        " AND cn.topic = bn.topic AND cn.source_event_id = bn.source_event_id",
        now,
    )
    due = await conn.fetch(
        "SELECT d.id, d.notification_id, d.recipient, d.channel, d.subscription_id, d.reason,"
        " n.topic, n.title, n.body, n.url, n.urgent, n.expires_at"
        " FROM notify_deliveries d JOIN notify_notifications n"
        " ON n.tenant_id = d.tenant_id AND n.id = d.notification_id"
        " WHERE (d.status = 'pending' OR (d.status = 'sending' AND d.done_at < $2))"
        " ORDER BY d.id LIMIT $1 FOR UPDATE OF d SKIP LOCKED",
        batch,
        now - LEASE,
    )
    done: list[tuple[int, str]] = []
    dm_due = any(r["channel"] == dm.DM for r in due)
    if dm_due and not (bot_on and await dm.can_send(conn)):
        # The bot stopped or was switched off since they were planned: none goes out, and none
        # takes a cap place.
        done = [(r["id"], "skipped") for r in due if r["channel"] == dm.DM]
        due = [r for r in due if r["channel"] != dm.DM]
    send, decided = await _decide(conn, tenant, list(due), cap, held, now)
    done += decided
    dms = [r for r in send if r["channel"] == dm.DM]
    send = [r for r in send if r["channel"] != dm.DM]
    done += [(r["id"], "sending") for r in dms]
    subs = {
        s["id"]: s
        for s in await conn.fetch(
            "SELECT id, endpoint, keys_sealed FROM notify_subscriptions WHERE id = ANY($1::text[])",
            [r["subscription_id"] for r in send],
        )
    }
    jobs = []
    lost: list[str] = []
    errors: dict[int, str] = {}
    for row in send:
        sub = subs.get(row["subscription_id"])
        if sub is None:
            done.append((row["id"], "skipped"))  # unsubscribed since
            lost.append(row["notification_id"])
            continue
        try:
            keys = json.loads(d.secrets.open_text(sub["keys_sealed"], keys_aad(tenant, sub["id"])))
        except Exception:
            # One row that does not open (a lost key, a damaged value) must not stop the event.
            log.exception("push keys do not open", extra={"tenant": tenant})
            done.append((row["id"], "failed"))
            errors[row["id"]] = KEYS_ERROR
            lost.append(row["notification_id"])
            continue
        jobs.append((row, sub, keys))
        done.append((row["id"], "sending"))
    await conn.executemany(
        "UPDATE notify_deliveries SET status = $2, done_at = $3, error = $4 WHERE id = $1",
        [(i, status, now, errors.get(i)) for i, status in done],
    )
    return jobs, dms, lost, len(due)


# The health box would otherwise blame the push service for a key problem on this server.
KEYS_ERROR = "the server couldn't open this device's push keys"


def push_error(answer: int) -> str:
    """A failed push's reason in words, at most 200 characters (migration 006)."""
    if answer == 0:
        return "the push service didn't answer"
    return f"the push service refused it ({answer})"


MAX_PASSES = 100
# What a caller that is not the sender loop sends itself (the consumer after an event, the crew
# test): one large alert would otherwise hold the consumer, and every other event's notifications
# behind it, until the 2,000th phone is sent. The loop sends the rest on its next tick, seconds
# later (tests/test_fan_out.py).
INLINE_PASSES = 3


async def deliver(d: Deps, tenant: str, *, batch: int = 100, passes: int | None = None) -> int:
    """Send what is pending at one event, at most `passes` batches (MAX_PASSES by default);
    returns how many pushes and DMs went out."""
    flags = await module_off.flags_for(d, tenant)
    if not module_off.is_on(flags):
        await _drop(d, tenant)
        return 0
    dms = module_off.is_on(flags, module_off.BOT)
    cap, fallback = await _settings(d)
    sent = 0
    # Batch after batch while one comes back full, or queued the DM fallbacks of pushes that all
    # failed: one event-wide alert reaches a large event's 2,000 phones at once, not 100 per tick
    # of the sender loop (O3 A, tests/test_fan_out.py). Bounded, so one event cannot hold the loop.
    for _ in range(MAX_PASSES if passes is None else passes):
        count, more = await _pass(d, tenant, batch, cap, fallback and dms, dms)
        sent += count
        if not more:
            break
    return sent


async def _pass(
    d: Deps, tenant: str, batch: int, cap: int, fallback: bool, bot_on: bool
) -> tuple[int, bool]:
    now = d.now()
    async with d.db.tenant(tenant) as conn:
        jobs, dms, failed, claimed = await _claim(d, conn, tenant, batch, cap, now, bot_on)
    ids = await dm.discord_ids(d, tenant, {r["recipient"].removeprefix("user:") for r in dms})
    answers = await asyncio.gather(
        *(
            d.push.send(
                sub["endpoint"],
                keys,
                payload(row["notification_id"], row["topic"], urgent=row["urgent"]),
                urgent=row["urgent"],
                expires_at=row["expires_at"],
                now=now,
            )
            for row, sub, keys in jobs
        ),
        return_exceptions=True,
    )
    sent = 0
    done: list[tuple[int, str]] = []
    errors: dict[int, str] = {}
    gone: list[tuple[str, str]] = []
    for (row, sub, _), answer in zip(jobs, answers, strict=True):
        if isinstance(answer, BaseException):
            log.error("push failed: %s", type(answer).__name__, extra={"tenant": tenant})
            answer = 0
        ok = 200 <= answer < 300
        sent += ok
        done.append((row["id"], "sent" if ok else "failed"))
        if not ok:  # the health box's last delivery says why (#782, D15)
            errors[row["id"]] = push_error(answer)
        if not ok:
            failed.append(row["notification_id"])
        if answer in GONE:
            gone.append((sub["id"], sub["endpoint"]))
    async with d.db.tenant(tenant) as conn:
        requested = await dm.request(d, conn, dms, ids)
        sent += sum(status == "sent" for _, status in requested)
        await conn.executemany(
            "UPDATE notify_deliveries SET status = $2, done_at = $3, error = $4"
            " WHERE id = $1 AND status = 'sending'",
            [(i, status, now, errors.get(i)) for i, status in done + requested],
        )
        if gone:
            # The push service says the browser unsubscribed: the subscription is gone, unless it
            # moved to a new endpoint while this was in flight (sw.js's PATCH, #1578, #1582).
            await conn.execute(
                "DELETE FROM notify_subscriptions s USING unnest($1::text[], $2::text[])"
                " AS g(id, endpoint) WHERE s.id = g.id AND s.endpoint = g.endpoint",
                [i for i, _ in gone],
                [e for _, e in gone],
            )
        more = await dm.fallbacks(conn, sorted(set(failed)), fallback, now)
        await queue(conn, more)
        if claimed < batch and not more:
            await _forget_if_idle(conn)
    if dms:
        await d.outbox.flush(tenant)
    return sent, bool(more) or claimed >= batch


async def _drop(d: Deps, tenant: str) -> None:
    """Notifications switched off (#745): what waits is skipped, not held, so switching it on
    again never sends a stale push late. Rows being sent are left to finish, but not those a
    crash left (`LEASE`), which would otherwise keep the event on the sender's list."""
    now = d.now()
    async with d.db.tenant(tenant) as conn:
        await conn.execute(
            "UPDATE notify_deliveries SET status = 'skipped', done_at = $1"
            " WHERE status IN ('pending', 'held') OR (status = 'sending' AND done_at < $2)",
            now,
            now - LEASE,
        )
        await _forget_if_idle(conn)


async def _forget_if_idle(conn: Any) -> None:
    if await conn.fetchval(f"SELECT pg_try_advisory_xact_lock({PLAN_LOCK})") and not (
        await conn.fetchval(
            "SELECT EXISTS (SELECT 1 FROM notify_deliveries"
            " WHERE status IN ('pending', 'sending', 'held'))"
        )
    ):
        await conn.execute(
            "DELETE FROM notify_delivery_tenants WHERE tenant_id = "
            "current_setting('lanstage.tenant')"
        )


async def tick(d: Deps) -> int:
    """Send what is pending at every event that has deliveries waiting."""
    async with d.db.platform() as conn:
        tenants = [
            r["tenant_id"]
            for r in await conn.fetch("SELECT tenant_id FROM notify_delivery_tenants ORDER BY 1")
        ]
    sent = 0
    for tenant in tenants:
        try:
            with tenant_scope(tenant):
                sent += await deliver(d, tenant)
        except Exception:
            log.exception("delivery failed", extra={"tenant": tenant})
    return sent


async def run(d: Deps, interval_seconds: float = 5.0) -> None:
    """The loop every container runs until cancelled."""
    while True:
        try:
            await tick(d)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("delivery tick failed")
        await asyncio.sleep(interval_seconds)
