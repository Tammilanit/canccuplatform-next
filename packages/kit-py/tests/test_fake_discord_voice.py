"""The fake Discord's voice (#129): who is in which voice channel, moving a member between rooms
(Discord's 40032 for someone not in voice) and deleting a channel, which drops whoever was in it."""

from __future__ import annotations

from lanstage_kit.testing.discord import FakeDiscord

API = "https://discord.test/api/v10"


def bot(token: str) -> dict[str, str]:
    return {"Authorization": f"Bot {token}"}


async def test_a_member_in_voice_is_moved_and_one_out_of_voice_is_refused() -> None:
    fake = FakeDiscord()
    app = fake.add_application("Demo Bot")
    guild = fake.add_guild("Demo Community", bots=[app.id])
    lounge = fake.add_channel(guild.id, "Lounge", type=2)
    lobby = fake.add_channel(guild.id, "Demo Game lobby", type=2)
    here, away = fake.add_user("Player One"), fake.add_user("Player Two")
    fake.add_member(guild.id, here.id)
    fake.add_member(guild.id, away.id)
    state = fake.join_voice(guild.id, here.id, lounge)
    assert state == {"guild_id": guild.id, "user_id": here.id, "channel_id": lounge}
    async with fake.http_client() as http:
        moved = await http.patch(
            f"{API}/guilds/{guild.id}/members/{here.id}",
            json={"channel_id": lobby},
            headers=bot(app.token),
        )
        refused = await http.patch(
            f"{API}/guilds/{guild.id}/members/{away.id}",
            json={"channel_id": lobby},
            headers=bot(app.token),
        )
    assert moved.status_code == 200 and guild.voice == {here.id: lobby}
    assert refused.status_code == 400 and refused.json()["code"] == 40032


async def test_a_deleted_channel_drops_its_people_and_shows_in_the_snapshot_no_more() -> None:
    fake = FakeDiscord()
    app = fake.add_application("Demo Bot")
    guild = fake.add_guild("Demo Community", bots=[app.id])
    room = fake.add_channel(guild.id, "Team Red", type=2)
    player = fake.add_user("Player One")
    fake.add_member(guild.id, player.id)
    fake.join_voice(guild.id, player.id, room)
    assert guild.as_payload()["voice_states"] == [
        {"guild_id": guild.id, "user_id": player.id, "channel_id": room}
    ]
    async with fake.http_client() as http:
        gone = await http.delete(f"{API}/channels/{room}", headers=bot(app.token))
        again = await http.delete(f"{API}/channels/{room}", headers=bot(app.token))
    assert gone.status_code == 200 and gone.json()["id"] == room
    assert again.status_code == 404 and again.json()["code"] == 10003
    assert room not in guild.channels and guild.voice == {}
    assert guild.as_payload()["voice_states"] == []


async def test_leaving_voice_and_a_bot_outside_the_guild() -> None:
    fake = FakeDiscord()
    app, other = fake.add_application("Demo Bot"), fake.add_application("Other Bot")
    guild = fake.add_guild("Demo Community", bots=[app.id])
    room = fake.add_channel(guild.id, "Team Blue", type=2)
    player = fake.add_user("Player One")
    fake.add_member(guild.id, player.id)
    fake.join_voice(guild.id, player.id, room)
    left = fake.join_voice(guild.id, player.id, None)
    assert left["channel_id"] is None and guild.voice == {}
    async with fake.http_client() as http:
        r = await http.delete(f"{API}/channels/{room}", headers=bot(other.token))
    assert r.status_code == 403 and room in guild.channels
