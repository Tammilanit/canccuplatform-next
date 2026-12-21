"""Alert settings' "Where alerts go" and Health's "Not delivered" (#1303): the webhook set,
replaced and removed from the page as the API would, never shown back; an incident whose alert
could not be delivered says so."""

from __future__ import annotations

from dataclasses import replace

import pytest
from conftest import START, World, owner_and_member
from lanstage_kit.secrets import SecretBox
from test_alert_api import ON_DUTY, as_role, dark, engine, keep_roles  # noqa: F401
from test_alert_webhook_secret import HOOK, box

from lanstage_admin.alert_delivery import Delivery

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
