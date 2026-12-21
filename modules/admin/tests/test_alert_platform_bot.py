"""The platform guild's paths (#1303; U16, O6): `/platform status` and a platform alert's
Acknowledge and Mute 1 h from Discord, only for a superadmin with two-factor, only from the bot
with its bot-admin key."""

from __future__ import annotations

from conftest import BOT_ADMIN_KEY, SERVICE_KEY, World
from lanstage_kit import ServiceIdentity
from test_alert_api import dark
from test_superadmin_sign_in import superadmin_session

from lanstage_admin.health import Check, Part


def bot(key: str = BOT_ADMIN_KEY, caller: str = "bot") -> dict[str, str]:
    headers = ServiceIdentity(caller, SERVICE_KEY).headers("admin")
    return headers | {"x-lanstage-bot-admin-key": key}


async def test_status_and_ack_for_a_superadmin_only(world: World) -> None:
    await superadmin_session(world)  # Discord id 9001 signed in once, flagged, two-factor on
    assert world.alerts is not None
    await world.alerts.store.save(None, [dark(1, "part:screen", "platform")])
    world.watch.latest = Check(
        world.clock[0], (Part("screen", "down", "v1"), Part("bot", "ok", "v1"))
    )
    r = await world.internal.get(
        "/internal/admin/platform/status", params={"discord_user_id": "9001"}, headers=bot()
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["parts"] == [{"name": "screen", "status": "down"}, {"name": "bot", "status": "ok"}]
    assert body["versions"] == ["v1"] and body["live_events"] == 0
    assert [i["id"] for i in body["incidents"]] == ["inc1"]
    acked = await world.internal.post(
        "/internal/admin/platform/incidents/inc1/ack",
        json={"discord_user_id": "9001"},
        headers=bot(),
    )
    assert acked.status_code == 200 and acked.json()["acked_at"] is not None
    muted = await world.internal.post(
        "/internal/admin/platform/incidents/inc1/mute",
        json={"discord_user_id": "9001"},
        headers=bot(),
    )
    assert muted.status_code == 200 and muted.json()["muted_until"] is not None


async def test_anyone_else_is_refused(world: World) -> None:
    await superadmin_session(world)
    path = "/internal/admin/platform/status"
    who = {"discord_user_id": "9001"}
    no_key = await world.internal.get(path, params=who, headers=bot(key="wrong"))
    assert no_key.status_code == 403 and no_key.json()["error"]["code"] == "service_forbidden"
    other = await world.internal.get(path, params=who, headers=bot(caller="screen"))
    assert other.status_code == 403
    unknown = await world.internal.get(path, params={"discord_user_id": "4242"}, headers=bot())
    assert unknown.status_code == 404 and unknown.json()["error"]["code"] == "no_account"
    [user_id] = list(world.superadmins.by_user)
    world.superadmins.remove(user_id)
    gone = await world.internal.get(path, params=who, headers=bot())
    assert gone.status_code == 403 and gone.json()["error"]["code"] == "superadmin_required"
