"""The webhook fallback (#1303; D6, E1, E2, O3 of the step 10 plan): what the bot has not taken
after `WAIT` goes through the audience's Discord webhook with the same words, and a link button
"Open in admin" instead of Acknowledge (a webhook takes no clicks). The incident keeps one webhook
message, edited in place; a reminder is a message of its own. When no webhook is set or Discord
refuses it, the delivery is "not delivered" and tried again every 5 minutes, the recovery too.

At most 10 new messages per audience in 10 minutes (O3): past them one digest stands for the
rest, its count edited in place. Edits are no new message."""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable
from dataclasses import replace
from datetime import datetime
from typing import Any

import httpx
from lanstage_kit.alert_message import digest, embed, reminder

from .alert_delivery import CAP, CAP_WINDOW, RETRY, Delivery, DeliveryStore
from .alert_rules import Incident
from .alert_store import Scope

log = logging.getLogger("lanstage.admin")
NO_PINGS: dict[str, list[str]] = {"parse": []}
NEW_ONES = ("post", "reminder", "digest")
FIRSTS = ("admin.alert.opened", "admin.alert.reminded")


class Refused(Exception):
    """Discord answered the webhook with an error."""


def view_of(inc: Incident) -> dict[str, Any]:
    """The incident as kit's alert message reads it, from what admin holds now."""
    view: dict[str, Any] = {
        "id": inc.id,
        "kind": inc.kind,
        "title": inc.title(),
        "audience": inc.audience,
        "state": "keeps_changing" if inc.keeps_changing else inc.state,
        "since": inc.opened_at.isoformat(),
        "acked": inc.acked_at is not None,
        "ack_note": inc.ack_note,
        "muted_until": inc.muted_until.isoformat() if inc.muted_until else None,
    }
    if inc.closed_at is not None:
        joined = any(e.get("what") == "joined" for e in inc.timeline)
        view["closed"] = "joined" if joined else "recovered"
        if not joined:
            view["title"] = inc.back_title()
        view["down_seconds"] = int((inc.closed_at - inc.opened_at).total_seconds())
    return view


def _buttons(link: str | None, label: str = "Open in admin") -> list[dict[str, Any]]:
    if link is None:
        return []
    return [{"type": 1, "components": [{"type": 2, "style": 5, "label": label, "url": link}]}]


class Fallback:
    def __init__(
        self,
        store: DeliveryStore,
        incident: Callable[[Scope, str], Awaitable[Incident | None]],
        url_of: Callable[[Scope], Awaitable[str | None]],
        link_of: Callable[[Scope, str], Awaitable[str | None]],
        http: httpx.AsyncClient,
        clock: Callable[[], datetime],
        discord_of: Callable[[str], Awaitable[str | None]] | None = None,
    ) -> None:
        self.store = store
        self._incident = incident
        self._url_of = url_of
        self._link_of = link_of
        self._http = http
        self._clock = clock
        self._discord_of = discord_of

    async def round(self, scope: Scope) -> None:
        """Every delivery that is due, oldest first; never raises for one of them."""
        now = self._clock()
        for row in await self.store.due(scope, now):
            if not await self.store.take(scope, row):
                continue  # the bot claimed it meanwhile
            row = replace(row, state="webhook", next_at=None)
            try:
                url = await self._url_of(scope)
                done = None if url is None else await self._carry(scope, row, url, now)
            except (httpx.HTTPError, Refused, ValueError) as exc:
                log.warning("the alert webhook failed (%s); next try in 5 min", type(exc).__name__)
                done = None
            except Exception:
                # The take is committed: anything else left unsaved would keep the row
                # `webhook` with no `sent_at`, never retried and shown as delivered.
                log.exception("carrying an alert by webhook failed; next try in 5 min")
                done = None
            if done is None:
                done = replace(row, state="failed", next_at=now + RETRY, how=None)
            await self.store.save(scope, done)

    async def _carry(self, scope: Scope, row: Delivery, url: str, now: datetime) -> Delivery:
        inc = await self._incident(scope, row.incident_id)
        if inc is None:  # gone with its event: nothing left to say
            return replace(row, sent_at=now, how="gone")
        link = await self._link_of(scope, inc.id)
        shown = embed(view_of(inc), await self._acker(inc))
        body: dict[str, Any] = {"embeds": [shown], "components": _buttons(link)}
        message = await self.store.message_of(scope, inc.id)
        if message is not None and row.type not in FIRSTS:
            if await self._edit(url, message, body):
                return replace(row, sent_at=now, how="edit", message_id=message)
        how = "post"
        if message is not None and row.type == "admin.alert.reminded":
            body = {"content": reminder(row.data), "components": _buttons(link)}
            how = "reminder"
        sent = await self.store.sent_since(scope, now - CAP_WINDOW)
        if sum(1 for r in sent if r.how in NEW_ONES) >= CAP:
            return await self._capped(scope, row, url, now, sent)
        posted = await self._post(url, body)
        return replace(row, sent_at=now, how=how, message_id=posted if how == "post" else None)

    async def _acker(self, inc: Incident) -> str | None:
        """Who acked, as the bot names them (kit's alert_message.embed): a mention that pings
        nobody under NO_PINGS; None, "Someone", when their account has no Discord id."""
        if inc.acked_by is None or self._discord_of is None:
            return None
        try:
            discord_id = await self._discord_of(inc.acked_by)
        except Exception:
            log.warning("reading who acked an alert failed; the message says someone")
            return None
        # A dev or seeded account's id is no snowflake: a mention of it would show as raw text.
        return f"<@{discord_id}>" if discord_id and discord_id.isdigit() else None

    async def _capped(
        self, scope: Scope, row: Delivery, url: str, now: datetime, sent: list[Delivery]
    ) -> Delivery:
        # The newest digest: an older one may be deleted in Discord, and its 404 already led to
        # the newer one (a stable sort keeps the later of two at the same time last).
        digests = sorted(
            (r for r in sent if r.how == "digest" and r.message_id), key=lambda r: r.sent_at or now
        )
        held = digests[-1] if digests else None
        if held is not None and held.message_id is not None:
            count = held.count + 1
            if await self._edit(url, held.message_id, {"embeds": [digest(count)]}):
                await self.store.save(scope, replace(held, count=count))
                return replace(row, sent_at=now, how="capped")
        posted = await self._post(url, {"embeds": [digest(1)]})
        return replace(row, sent_at=now, how="digest", message_id=posted, count=1)

    async def _post(self, url: str, body: dict[str, Any]) -> str:
        params = {"wait": "true", "with_components": "true"}
        response = await self._http.post(
            url, params=params, json=body | {"allowed_mentions": NO_PINGS}
        )
        if response.status_code >= 300:
            raise Refused(str(response.status_code))
        return str(response.json()["id"])

    async def _edit(self, url: str, message_id: str, body: dict[str, Any]) -> bool:
        """False when the message is gone (404): the caller posts it anew."""
        response = await self._http.patch(
            f"{url}/messages/{message_id}",
            params={"with_components": "true"},
            json=body | {"allowed_mentions": NO_PINGS},
        )
        if response.status_code == 404:
            return False
        if response.status_code >= 300:
            raise Refused(str(response.status_code))
        return True
