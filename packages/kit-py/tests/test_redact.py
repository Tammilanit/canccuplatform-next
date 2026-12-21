"""canccumanager's redaction tests (`logs.test.ts`, D13), with the patterns now the kit's own."""

import pytest

from lanstage_kit import REDACTED, redact_line, redact_lines


def test_masks_bearer_key_value_and_webhook_and_leaves_other_text() -> None:
    line = "auth Bearer abcdef1234567890 token=hunter2 https://discord.com/api/webhooks/1/xyz ok"
    out = redact_line(line)
    assert "abcdef1234567890" not in out
    assert "hunter2" not in out
    assert "webhooks" not in out
    assert REDACTED in out
    assert out.endswith(" ok")


def test_a_key_value_secret_goes_with_its_name() -> None:
    assert redact_line("password=hunter2 started") == "[redacted] started"


@pytest.mark.parametrize(
    ("line", "value"),
    [
        ('api_key: "s3cr3t-value"', "s3cr3t-value"),
        ("API-KEY=abc123", "abc123"),
        ("secret='opensesame'", "opensesame"),
        ("passwd = letmein", "letmein"),
    ],
)
def test_key_value_spellings(line: str, value: str) -> None:
    out = redact_line(line)
    assert value not in out
    assert out.startswith(REDACTED)


def test_three_part_tokens_and_discordapp_webhooks() -> None:
    # Built here, not written out: a literal in the shape of a bot token trips secret scanning.
    token = ".".join(("a1" * 13, "b2" * 3, "c3" * 14))
    assert redact_line(f"login {token} done") == "login [redacted] done"
    assert redact_line("hook https://discordapp.com/api/webhooks/9/z-y") == "hook [redacted]"


def test_plain_lines_stay_as_they_are() -> None:
    line = "info   render job 4182 queued deck=asset_77 slides=48"
    assert redact_line(line) == line


def test_redact_lines_keeps_order() -> None:
    assert redact_lines(["a", "token=1", "b"]) == ["a", REDACTED, "b"]
