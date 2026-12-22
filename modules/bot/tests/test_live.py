"""The live state of one event's guild (D2): kept in memory, written behind to Valkey, read back
after a restart, cleared per feed when its flag goes off, and gone at archiving."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from fakes import MemoryKeys

from lanstage_bot.live import AS_OF, GuildLive, live_key, live_keys

GUILD = "g"


def snapshot() -> dict[str, Any]:
    return {
        "id": GUILD,
        "member_count": 3,
        "roles": [{"id": GUILD, "permissions": str(1 << 10)}],
        "channels": [{"id": "v1", "type": 2, "name": "Lobby", "permission_overwrites": []}],
        "members": [{"user": {"id": "1"}}, {"user": {"id": "2"}}, {"user": {"id": "3"}}],
        "presences": [
            {
                "user": {"id": "1"},
                "status": "online",
                "activities": [{"name": "Demo Quest", "type": 0}],
            },
            {"user": {"id": "2"}, "status": "idle", "activities": []},
        ],
        "voice_states": [{"user_id": "1", "channel_id": "v1"}],
    }


def counted(live: GuildLive) -> Any:
    return live.snapshot()


async def test_a_restart_reads_the_same_state_back() -> None:
    keys = MemoryKeys()
    live = GuildLive("ev-a")
    live.apply("GUILD_CREATE", snapshot())
    live.apply("PRESENCE_UPDATE", {"user": {"id": "3"}, "status": "dnd", "activities": []})
    await live.flush(keys)
    again = GuildLive("ev-a")
    await again.load(keys)
    assert counted(again) == counted(live)
    assert counted(again)["online"] == 1 and counted(again)["rooms"] == [
        {"channel_id": "v1", "name": "Lobby", "member_count": 1}
    ]
    assert again.guild_id == GUILD


async def test_a_flush_writes_what_changed_and_removes_what_left() -> None:
    keys = MemoryKeys()
    live = GuildLive("ev-a")
    live.apply("GUILD_CREATE", snapshot())
    await live.flush(keys)
    live.apply("VOICE_STATE_UPDATE", {"user_id": "1", "channel_id": None})
    await live.flush(keys)
    again = GuildLive("ev-a")
    await again.load(keys)
    assert counted(again)["in_voice"] == 0


async def test_each_feed_is_cleared_on_its_own() -> None:
    live = GuildLive("ev-a")
    live.apply("GUILD_CREATE", snapshot())
    live.clear("bot.voice")
    assert counted(live)["in_voice"] == 0 and counted(live)["online"] == 1
    live.clear("bot.presence")
    assert counted(live)["online"] == 0 and counted(live)["activities"] == []


async def test_drop_removes_every_key_of_the_event() -> None:
    keys = MemoryKeys()
    live = GuildLive("ev-a")
    live.apply("GUILD_CREATE", snapshot())
    await live.flush(keys)
    assert any(k.startswith("bot:live:ev-a:") for k in keys.values)
    await live.drop(keys)
    assert not any(k.startswith("bot:live:ev-a:") for k in keys.values)
    assert all(k.startswith("bot:live:ev-a:") for k in live_keys("ev-a"))


async def test_nothing_of_a_person_who_plays_nothing_but_their_discord_id_is_kept() -> None:
    """No name, nick or avatar of someone not playing: only ids and what the counts need."""
    keys = MemoryKeys()
    live = GuildLive("ev-a")
    data = snapshot()
    data["members"][2] = {"user": {"id": "3", "username": "secret-name"}, "nick": "secret-nick"}
    live.apply("GUILD_CREATE", data)
    await live.flush(keys)
    assert "secret" not in repr(keys.values)


def nicks(live: GuildLive) -> dict[str, str]:
    return dict(live.activities.nicks.values)


async def test_a_player_is_kept_by_their_nick_only_while_they_play() -> None:
    """#1494: the nick on the event's Discord, else the display name, else the username; written
    to Valkey for who plays only, and gone when they stop."""
    keys = MemoryKeys()
    live = GuildLive("ev-a")
    data = snapshot()
    data["members"] = [
        {
            "user": {"id": "1", "username": "user1", "global_name": "Global One"},
            "nick": " Nick  1 ",
        },
        {"user": {"id": "2", "username": "user2", "global_name": "Global Two"}, "nick": None},
        {"user": {"id": "3", "username": "user3"}},
    ]
    playing = [{"name": "Demo Quest", "type": 0}]
    data["presences"] = [
        {"user": {"id": u}, "status": "online", "activities": playing} for u in ("1", "2", "3")
    ]
    live.apply("GUILD_CREATE", data)
    assert nicks(live) == {"1": "Nick 1", "2": "Global Two", "3": "user3"}
    await live.flush(keys)
    again = GuildLive("ev-a")
    await again.load(keys)
    assert nicks(again) == nicks(live)
    live.apply("PRESENCE_UPDATE", {"user": {"id": "2"}, "status": "online", "activities": []})
    await live.flush(keys)
    assert "Global Two" not in repr(keys.values) and nicks(live) == {"1": "Nick 1", "3": "user3"}
    # Playing again names them again: the nick stays known while they are a member.
    live.apply("PRESENCE_UPDATE", {"user": {"id": "2"}, "status": "online", "activities": playing})
    assert nicks(live)["2"] == "Global Two"


async def test_a_changed_nick_follows_and_a_member_who_leaves_goes() -> None:
    live = GuildLive("ev-a")
    live.apply("GUILD_CREATE", snapshot())
    assert nicks(live) == {}  # the snapshot's members carry no name: counted, never named
    live.apply("GUILD_MEMBER_UPDATE", {"user": {"id": "1", "username": "u1"}, "nick": "Juno"})
    assert nicks(live) == {"1": "Juno"}
    live.apply("GUILD_MEMBER_UPDATE", {"user": {"id": "1", "username": "u1"}, "nick": None})
    assert nicks(live) == {"1": "u1"}
    live.apply("GUILD_MEMBER_REMOVE", {"user": {"id": "1"}})
    assert nicks(live) == {}


async def test_a_restarted_holder_keeps_a_players_nick_it_has_not_heard_again() -> None:
    keys = MemoryKeys()
    live = GuildLive("ev-a")
    live.apply("GUILD_CREATE", snapshot())
    live.apply("GUILD_MEMBER_UPDATE", {"user": {"id": "1", "username": "u1"}, "nick": "Juno"})
    await live.flush(keys)
    again = GuildLive("ev-a")
    await again.load(keys)
    again.apply(
        "PRESENCE_UPDATE",
        {"user": {"id": "1"}, "status": "online", "activities": [{"name": "Kart", "type": 0}]},
    )
    assert nicks(again) == {"1": "Juno"}


async def test_the_nicks_go_with_the_members_or_the_presence_feed() -> None:
    for flag in ("bot.members", "bot.presence"):
        live = GuildLive("ev-a")
        live.apply("GUILD_CREATE", snapshot())
        live.apply("GUILD_MEMBER_UPDATE", {"user": {"id": "1", "username": "u1"}, "nick": "Juno"})
        live.clear(flag)
        assert nicks(live) == {}
        # A nick heard before the members feed went off is not kept for later either.
        live.apply(
            "PRESENCE_UPDATE",
            {"user": {"id": "1"}, "status": "online", "activities": [{"name": "Kart", "type": 0}]},
        )
        assert nicks(live) == ({} if flag == "bot.members" else {"1": "Juno"})


async def test_a_failed_write_keeps_what_it_did_not_write() -> None:
    """A Valkey error or a cancel mid-flush loses no delta: the next flush writes it."""
    keys = MemoryKeys()
    live = GuildLive("ev-a")
    live.apply("GUILD_CREATE", snapshot())
    await live.flush(keys)
    live.apply("PRESENCE_UPDATE", {"user": {"id": "3"}, "status": "dnd", "activities": []})
    live.apply("VOICE_STATE_UPDATE", {"user_id": "1", "channel_id": None})
    real = keys.hash_write

    async def down(key: str, *args: Any) -> None:
        if key.endswith(":presence"):  # the slice that holds a delta
            raise ConnectionError("valkey went away")
        await real(key, *args)

    keys.hash_write = down  # type: ignore[method-assign,assignment]
    try:
        await live.flush(keys)
    except ConnectionError:
        pass
    keys.hash_write = real  # type: ignore[method-assign]
    await live.flush(keys)
    again = GuildLive("ev-a")
    await again.load(keys)
    assert counted(again) == counted(live)
    assert counted(again)["dnd"] == 1 and counted(again)["in_voice"] == 0


async def test_no_as_of_before_the_guild_is_known() -> None:
    """While the snapshot or the REST seed is missing, the paths must answer `available:
    false`, not an empty list as of now."""
    keys = MemoryKeys()
    live = GuildLive("ev-a")
    live.apply("PRESENCE_UPDATE", {"user": {"id": "1"}, "status": "online", "activities": []})
    await live.flush(keys, datetime(2026, 11, 27, 10, 0, tzinfo=UTC))
    assert await keys.get(live_key("ev-a", AS_OF)) is None
    live.apply("GUILD_CREATE", snapshot())
    await live.flush(keys, datetime(2026, 11, 27, 10, 1, tzinfo=UTC))
    assert await keys.get(live_key("ev-a", AS_OF)) is not None
