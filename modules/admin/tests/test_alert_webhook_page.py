"""Alert settings' "Where alerts go" and Health's "Not delivered" (#1303): the webhook set,
replaced and removed from the page as the API would, never shown back; an incident whose alert
could not be delivered says so."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import replace

import httpx
import pytest
from conftest import START, World, owner_and_member
from lanstage_kit.secrets import SecretBox
from test_alert_api import ON_DUTY, as_role, dark, engine, keep_roles  # noqa: F401
from test_alert_webhook_secret import HOOK, box

from lanstage_admin.alert_delivery import Delivery
from lanstage_admin.alert_webhook_page import webhook_section
from lanstage_admin.alert_where import Targets, bot_purposes

__all__ = ["box"]


@pytest.fixture
def sealed(box: SecretBox) -> SecretBox:
    return box


async def test_the_webhook_is_set_and_removed_from_alert_settings(
    world: World, caplog: pytest.LogCaptureFixture, sealed: SecretBox
) -> None:
    owner, member = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    r = await browser.post("/health-view/alerts/webhook", data={"url": HOOK})
    assert r.status_code == 303, r.text[:300]
    assert r.headers["location"].endswith("?webhook=saved#webhook")
    page = (await browser.get("/health-view/alerts?webhook=saved")).text
    assert "Webhook saved." in page and "…WXYZ" in page and HOOK not in page
    assert 'type=password id="lanstage-alert-webhook"' in page and ">Replace<" in page
    assert world.audits[-1][2] == "admin.alert_webhook.set"
    # A reader sees whether it is set, never a form.
    await as_role(world, member, ON_DUTY)
    seen = (await world.browser(member).get("/health-view/alerts")).text
    assert "…WXYZ" in seen and "lanstage-alert-webhook" not in seen
    refused = await world.browser(member).post("/health-view/alerts/webhook", data={"url": HOOK})
    assert refused.status_code == 403
    bad = await browser.post("/health-view/alerts/webhook", data={"url": "https://evil.example/x"})
    assert bad.headers["location"].endswith("?webhook=bad#webhook")
    assert "not a Discord webhook" in (await browser.get("/health-view/alerts?webhook=bad")).text
    gone = await browser.post("/health-view/alerts/webhook/remove")
    assert gone.headers["location"].endswith("?webhook=removed#webhook")
    assert "Not set" in (await browser.get("/health-view/alerts")).text
    assert [a[2] for a in world.audits][-1:] == ["admin.alert_webhook.revoked"]


async def test_an_alert_not_delivered_says_so_on_health(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    told = replace(dark(), told_at=START)
    await engine(world).store.save("demo", [told])
    page = (await world.browser(owner).get("/health-view")).text
    assert "Told the crew at" in page and "Not delivered" not in page
    failed = Delivery("e1", "inc1", "admin.alert.opened", {}, START, state="failed")
    await engine(world).deliveries.add("demo", [failed])
    page = (await world.browser(owner).get("/health-view")).text
    assert "Not delivered: retrying every 5 min" in page
    detail = (await world.browser(owner).get("/health-view/incidents/inc1")).text
    assert "Not delivered: retrying every 5 min" in detail


class Purposes:
    """The bot's purposes as `GET /api/bot/guild/purposes` names them, asked as the person."""

    def __init__(self, targets: Targets | None) -> None:
        self.targets = targets
        self.asked: list[tuple[str, str | None, str | None]] = []

    async def __call__(self, host: str, headers: Mapping[str, str]) -> Targets | None:
        self.asked.append((host, headers.get("cookie"), headers.get("x-forwarded-for")))
        return self.targets


async def test_where_alerts_go_names_the_channel_the_role_and_who_set_the_webhook(
    world: World, caplog: pytest.LogCaptureFixture, sealed: SecretBox
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    browser = world.browser(owner)
    purposes = Purposes(Targets("crew-alerts", "Crew on duty"))
    engine(world).bot_purposes = purposes
    await browser.post("/health-view/alerts/webhook", data={"url": HOOK})
    page = (await browser.get("/health-view/alerts", headers={"x-forwarded-for": "10.0.0.7"})).text
    assert purposes.asked and purposes.asked[-1][0] == "admin.example.test"
    # The person's address, as Caddy gave it: an event with restricted admin access checks it.
    assert purposes.asked[-1][2] == "10.0.0.7"
    assert purposes.asked[-1][1] is not None and owner in purposes.asked[-1][1]
    # The frame's order: where alerts go, then what alerts.
    assert page.index("Where alerts go") < page.index("A screen is dark")
    assert "#crew-alerts" in page and "@Crew on duty" in page
    assert 'href="/bot/channels"' in page
    assert "…WXYZ" in page and "Set by Olli" in page


async def test_without_the_bot_s_answer_the_discord_page_says_where(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    engine(world).bot_purposes = Purposes(None)
    page = (await world.browser(owner).get("/health-view/alerts")).text
    assert "Picked on the Discord page" in page and 'href="/bot/channels"' in page
    assert "#crew-alerts" not in page


async def test_the_bot_s_purposes_are_read_as_the_person_and_only_bound_ones_named() -> None:
    seen: list[httpx.Request] = []

    def answer(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.headers.get("cookie") != "lanstage_session=s1":
            return httpx.Response(403, json={"error": {"code": "missing_right"}})
        purposes = [
            {"purpose": "alerts", "state": "bound", "target_name": "crew-alerts"},
            {"purpose": "alert_role", "state": "missing", "target_name": None},
            {"purpose": "food", "state": "bound", "target_name": "food"},
        ]
        return httpx.Response(200, json={"purposes": purposes})

    http = httpx.AsyncClient(transport=httpx.MockTransport(answer))
    read = bot_purposes("http://bot:8080/", http)
    asked = {"cookie": "lanstage_session=s1", "x-forwarded-for": "10.0.0.7", "x-other": "no"}
    said = await read("demo.example.test", asked)
    assert said == Targets("crew-alerts", None)
    assert seen[0].url == "http://bot:8080/api/bot/guild/purposes"
    assert seen[0].headers["host"] == "demo.example.test"
    assert seen[0].headers["x-forwarded-for"] == "10.0.0.7"
    assert "x-other" not in seen[0].headers  # the cookie and the address, nothing else
    assert await read("demo.example.test", {}) is None
    assert "x-forwarded-for" not in seen[1].headers


def test_a_webhook_whose_setter_has_no_name_says_the_day() -> None:
    kept = {"set": True, "last4": "k9Qe", "set_by": "u_x", "set_at": "2026-12-12T10:00:00+00:00"}
    shown = webhook_section(kept, False, "")
    assert "Set on 12 Dec" in shown and "Set by" not in shown
    assert "Set by Player Three, 12 Dec" in webhook_section(kept, False, "", None, "Player Three")
