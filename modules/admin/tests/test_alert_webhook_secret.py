"""The event's alert webhook (#1303; D6): write-only, sealed for its event, only the last four
characters shown, set and revoked audited, and only Discord's own webhook addresses."""

from __future__ import annotations

import pytest
from conftest import World, owner_and_member
from lanstage_kit.secrets import SecretBox
from test_alert_api import as_role, keep_roles  # noqa: F401  (restores the roles)

from lanstage_admin.alert_webhook_store import Webhooks

HOOK = "https://discord.com/api/webhooks/123456789012345678/" + "a" * 36 + "WXYZ"


@pytest.fixture
def box(world: World) -> SecretBox:
    sealed = SecretBox({1: b"k" * 32}, 1)
    assert world.alerts is not None
    world.alerts.webhooks = Webhooks(world.alerts.webhooks.store, sealed)
    return sealed


async def test_set_shows_the_last_four_and_opens_only_for_its_event(
    world: World, caplog: pytest.LogCaptureFixture, box: SecretBox
) -> None:
    owner, member = await owner_and_member(world, caplog)
    assert (
        await world.browser(member).put("/api/admin/alerts/webhook", json={"url": HOOK})
    ).status_code == 403
    r = await world.browser(owner).put("/api/admin/alerts/webhook", json={"url": HOOK})
    assert r.status_code == 200 and r.json()["last4"] == "WXYZ" and r.json()["set"] is True
    shown = (await world.browser(owner).get("/api/admin/alerts/webhook")).text
    assert HOOK not in shown and "WXYZ" in shown
    webhooks = world.alerts.webhooks  # type: ignore[union-attr]
    assert await webhooks.url_of("demo") == HOOK
    assert await webhooks.url_of("other") is None
    assert world.audits[-1][2] == "admin.alert_webhook.set"
    assert HOOK not in repr(world.audits)


@pytest.mark.parametrize(
    "url",
    [
        "http://discord.com/api/webhooks/123456789012345678/" + "a" * 40,
        "https://evil.example/api/webhooks/123456789012345678/" + "a" * 40,
        "https://discord.com.evil.example/api/webhooks/123456789012345678/" + "a" * 40,
        "https://discord.com/api/webhooks/1/short",
    ],
)
async def test_only_discord_s_webhook_addresses(
    world: World, caplog: pytest.LogCaptureFixture, box: SecretBox, url: str
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    r = await world.browser(owner).put("/api/admin/alerts/webhook", json={"url": url})
    assert r.status_code == 400 and r.json()["error"]["code"] == "invalid_request"


async def test_revoke_is_audited_and_reading_needs_health(
    world: World, caplog: pytest.LogCaptureFixture, box: SecretBox
) -> None:
    owner, member = await owner_and_member(world, caplog)
    await world.browser(owner).put("/api/admin/alerts/webhook", json={"url": HOOK})
    assert (await world.browser(member).get("/api/admin/alerts/webhook")).status_code == 403
    await as_role(world, member, frozenset({"admin.health.read"}))
    assert (await world.browser(member).get("/api/admin/alerts/webhook")).json()["set"] is True
    assert (await world.browser(member).delete("/api/admin/alerts/webhook")).status_code == 403
    assert (await world.browser(owner).delete("/api/admin/alerts/webhook")).status_code == 204
    assert world.audits[-1][2] == "admin.alert_webhook.revoked"
    assert (await world.browser(owner).get("/api/admin/alerts/webhook")).json()["set"] is False


async def test_no_secrets_key_keeps_no_webhook(
    world: World, caplog: pytest.LogCaptureFixture
) -> None:
    owner, _ = await owner_and_member(world, caplog)
    r = await world.browser(owner).put("/api/admin/alerts/webhook", json={"url": HOOK})
    assert r.status_code == 503
