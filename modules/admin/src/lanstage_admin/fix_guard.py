"""The restart guard (#1304, E8 A): before a part is restarted, what runs in each live event that a
restart could drop: an emergency, a takeover, a tournament session on the screens (a cast too,
once the Cast track runs one; nothing reads it before). A person restarting sees each live event
and its work and types the part's name; an automatic restart waits while any runs, and also while
a read did not answer (fail-closed, legacy P2: a fact that never arrived never allowed it). The
one carve-out: an automatic restart of Moments or the tournament counts that part's own unread as
clear. The part is down, so what it ran is gone already and its restart drops nothing more, while
its failed read would hold its restart for as long as any event is live. It is still read: down
is only a missed health probe, and a Moments that still answers with an emergency on air holds."""

from __future__ import annotations

import logging
from dataclasses import dataclass

from lanstage_kit import KitError

from .alert_engine import Others
from .fix_clients import FixClients

log = logging.getLogger("lanstage.admin")


@dataclass(frozen=True)
class LiveWork:
    tenant_id: str
    name: str
    running: tuple[str, ...]
    unread: bool = False  # Moments or the tournament did not answer: unknown, not clear


async def live_work(others: Others, clients: FixClients, down: str | None = None) -> list[LiveWork]:
    """`down`: the part an automatic restart brings back, whose own unread counts as clear."""
    out = []
    for tenant, event in sorted((await others.live()).items()):
        try:
            running = await clients.on_air(tenant, down)
            out.append(LiveWork(tenant, event.name or tenant, tuple(running)))
        except KitError as exc:
            log.warning("live work unread (%s)", exc.code, extra={"tenant": tenant})
            out.append(LiveWork(tenant, event.name or tenant, (), unread=True))
    return out


def clear(work: list[LiveWork]) -> bool:
    return all(not w.running and not w.unread for w in work)


def said(work: list[LiveWork]) -> str:
    """One line for the log and the timeline: what held an automatic restart."""
    bits = []
    for w in work:
        if w.running:
            bits.append(f"{w.name}: {', '.join(w.running)}")
        elif w.unread:
            bits.append(f"{w.name}: what runs there could not be read")
    return "; ".join(bits)
