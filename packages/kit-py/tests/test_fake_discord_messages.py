"""The fake's messages beyond posting (#852): reading one back, an edit's time, pins, and direct
messages, which reach only someone who shares a guild with the bot, as Discord's do."""

from __future__ import annotations

import httpx

from lanstage_kit.testing.discord import FakeDiscord, Intents

API = "https://discord.test/api/v10"


def bot(token: str) -> dict[str, str]:
    return {"Authorization": f"Bot {token}"}


async def posted(http: httpx.AsyncClient, token: str, channel: str) -> str:
    url = f"{API}/channels/{channel}/messages"
    r = await http.post(url, headers=bot(token), json={"content": "x"})
    return str(r.json()["id"])


async def test_a_message_reads_back_and_a_deleted_one_is_unknown() -> None:
    fake = FakeDiscord()
    app = fake.add_application("Demo Bot")
    guild = fake.add_guild("Demo Community", bots=[app.id])
    channel = fake.add_channel(guild.id, "food")
    async with fake.http_client() as http:
        mid = await posted(http, app.token, channel)
        found = await http.get(f"{API}/channels/{channel}/messages/{mid}", headers=bot(app.token))
        assert found.status_code == 200 and found.json()["content"] == "x"
        assert found.json()["edited_timestamp"] is None
        fake.delete_message(channel, mid)  # someone in the guild deleted it
        gone = await http.get(f"{API}/channels/{channel}/messages/{mid}", headers=bot(app.token))
        assert gone.status_code == 404 and gone.json()["code"] == 10008


async def test_an_edit_carries_its_time() -> None:
    fake = FakeDiscord()
    app = fake.add_application("Demo Bot")
    guild = fake.add_guild("Demo Community", bots=[app.id])
    channel = fake.add_channel(guild.id, "food")
    async with fake.http_client() as http:
        mid = await posted(http, app.token, channel)
        path = f"{API}/channels/{channel}/messages/{mid}"
        await http.patch(path, headers=bot(app.token), json={"content": "y"})
    assert fake.messages[channel][0]["edited_timestamp"] is not None


async def test_pins_are_kept_per_channel_and_can_be_taken_away() -> None:
    fake = FakeDiscord()
    app = fake.add_application("Demo Bot")
    guild = fake.add_guild("Demo Community", bots=[app.id])
    channel = fake.add_channel(guild.id, "now-and-next")
    async with fake.http_client() as http:
        mid = await posted(http, app.token, channel)
        pin = await http.put(f"{API}/channels/{channel}/pins/{mid}", headers=bot(app.token))
        assert pin.status_code == 204
        pins = await http.get(f"{API}/channels/{channel}/pins", headers=bot(app.token))
        assert [m["id"] for m in pins.json()] == [mid]
        fake.unpin(channel, mid)  # someone unpinned it
        pins = await http.get(f"{API}/channels/{channel}/pins", headers=bot(app.token))
        assert pins.json() == []
        unknown = await http.put(f"{API}/channels/{channel}/pins/1234", headers=bot(app.token))
        assert unknown.status_code == 404


async def test_a_direct_message_reaches_a_member_of_a_shared_guild() -> None:
    fake = FakeDiscord()
    app = fake.add_application("Demo Bot")
    guild = fake.add_guild("Demo Community", bots=[app.id])
    member, stranger = fake.add_user("Player One"), fake.add_user("Stranger")
    fake.add_member(guild.id, member.id)
    async with fake.http_client() as http:
        opened = await http.post(
            f"{API}/users/@me/channels", headers=bot(app.token), json={"recipient_id": member.id}
        )
        assert opened.status_code == 200 and opened.json()["type"] == 1
        again = await http.post(
            f"{API}/users/@me/channels", headers=bot(app.token), json={"recipient_id": member.id}
        )
        assert again.json()["id"] == opened.json()["id"]  # one DM channel per person
        await posted(http, app.token, opened.json()["id"])
        other = await http.post(
            f"{API}/users/@me/channels", headers=bot(app.token), json={"recipient_id": stranger.id}
        )
        refused = await http.post(
            f"{API}/channels/{other.json()['id']}/messages",
            headers=bot(app.token),
            json={"content": "x"},
        )
    assert refused.status_code == 403 and refused.json()["code"] == 50007
    assert [m["content"] for m in fake.dms(member.id)] == ["x"]
    assert fake.dms(stranger.id) == []


async def test_a_direct_message_to_nobody_known_is_refused() -> None:
    fake = FakeDiscord()
    app = fake.add_application("Demo Bot")
    async with fake.http_client() as http:
        r = await http.post(
            f"{API}/users/@me/channels", headers=bot(app.token), json={"recipient_id": "1234"}
        )
    assert r.status_code == 400


def a_persons_picture(fake: FakeDiscord, channel: str) -> str:
    mid = fake.snowflake()
    attachment = {"id": "1", "filename": "a.jpg", "content_type": "image/jpeg", "url": "x"}
    message = {"id": mid, "channel_id": channel, "content": "hi", "attachments": [attachment]}
    fake.messages.setdefault(channel, []).append({**message, "author": {"id": "5"}})
    return mid


async def test_a_persons_message_reads_back_empty_without_the_message_content_intent() -> None:
    fake = FakeDiscord()
    app = fake.add_application("Demo Bot", privileged=Intents.GUILD_MEMBERS)
    guild = fake.add_guild("Demo Community", bots=[app.id])
    channel = fake.add_channel(guild.id, "photos")
    mid = a_persons_picture(fake, channel)
    async with fake.http_client() as http:
        own = await posted(http, app.token, channel)
        url = f"{API}/channels/{channel}/messages"
        theirs = (await http.get(f"{url}/{mid}", headers=bot(app.token))).json()
        mine = (await http.get(f"{url}/{own}", headers=bot(app.token))).json()
        flags = (await http.get(f"{API}/applications/@me", headers=bot(app.token))).json()
    assert (theirs["content"], theirs["attachments"]) == ("", [])
    assert mine["content"] == "x"  # the bot's own message keeps its content
    assert flags["flags"] & (1 << 18) == 0


async def test_with_the_intent_the_picture_reads_back_and_the_flag_says_so() -> None:
    fake = FakeDiscord()
    app = fake.add_application("Demo Bot")
    guild = fake.add_guild("Demo Community", bots=[app.id])
    channel = fake.add_channel(guild.id, "photos")
    mid = a_persons_picture(fake, channel)
    async with fake.http_client() as http:
        theirs = await http.get(f"{API}/channels/{channel}/messages/{mid}", headers=bot(app.token))
        flags = (await http.get(f"{API}/applications/@me", headers=bot(app.token))).json()
    assert theirs.json()["attachments"][0]["filename"] == "a.jpg"
    assert flags["flags"] & (1 << 18)


async def test_the_bots_own_reaction_comes_and_goes() -> None:
    fake = FakeDiscord()
    app = fake.add_application("Demo Bot")
    guild = fake.add_guild("Demo Community", bots=[app.id])
    channel = fake.add_channel(guild.id, "photos")
    mid = a_persons_picture(fake, channel)
    url = f"{API}/channels/{channel}/messages/{mid}/reactions/%E2%9C%85/@me"
    async with fake.http_client() as http:
        assert (await http.put(url, headers=bot(app.token))).status_code == 204
        assert (await http.put(url, headers=bot(app.token))).status_code == 204
        assert fake.reactions[(channel, mid)] == ["✅"]
        assert (await http.delete(url, headers=bot(app.token))).status_code == 204
        assert fake.reactions[(channel, mid)] == []
        gone = url.replace(mid, "1234")
        assert (await http.put(gone, headers=bot(app.token))).status_code == 404
