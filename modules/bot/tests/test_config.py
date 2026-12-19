"""The shared application comes from the environment, all of it or none (contracts/bot.md)."""

from __future__ import annotations

import pytest
from lanstage_kit import ConfigError

from lanstage_bot.config import DISCORD_API, Hosts, discord_config

FULL = {
    "LANSTAGE_BOT_APPLICATION_ID": "100000000000000002",
    "LANSTAGE_BOT_TOKEN": "a-token",
    "LANSTAGE_BOT_CLIENT_SECRET": "a-secret",
}


def test_the_shared_application_is_read_whole() -> None:
    config = discord_config(FULL)
    assert config.shared is not None
    assert (config.shared.application_id, config.shared.token) == ("100000000000000002", "a-token")
    assert config.api_url == DISCORD_API == "https://discord.com/api/v10"


def test_none_of_it_runs_without_a_shared_bot() -> None:
    assert discord_config({}).shared is None


def test_part_of_it_stops_the_start() -> None:
    with pytest.raises(ConfigError, match="LANSTAGE_BOT_CLIENT_SECRET"):
        discord_config({k: v for k, v in FULL.items() if k != "LANSTAGE_BOT_CLIENT_SECRET"})


def test_an_application_id_is_a_snowflake() -> None:
    with pytest.raises(ConfigError, match="LANSTAGE_BOT_APPLICATION_ID"):
        discord_config({**FULL, "LANSTAGE_BOT_APPLICATION_ID": "demo-bot"})


def test_the_api_can_point_at_the_fake_discord() -> None:
    config = discord_config(
        {**FULL, "LANSTAGE_DISCORD_API_URL": "http://fake-discord:8080/api/v10/"}
    )
    assert config.api_url == "http://fake-discord:8080/api/v10"


def test_an_application_id_of_other_digits_than_ascii_is_refused() -> None:
    with pytest.raises(ConfigError, match="LANSTAGE_BOT_APPLICATION_ID"):
        discord_config({**FULL, "LANSTAGE_BOT_APPLICATION_ID": "\uff11" * 18})  # fullwidth one


def test_an_event_url_keeps_the_public_origins_scheme_and_port() -> None:
    hosts = Hosts(signin=None, superadmin=None, public_url="http://192.0.2.10:8080")
    assert hosts.event_url("a.example.test", "/bot/") == "http://a.example.test:8080/bot/"
    plain = Hosts(signin=None, superadmin=None, public_url="http://192.0.2.10")
    assert plain.event_url("a.example.test", "/bot/") == "http://a.example.test/bot/"
    none = Hosts(signin=None, superadmin=None, public_url=None)
    assert none.event_url("a.example.test", "/bot/") == "https://a.example.test/bot/"
