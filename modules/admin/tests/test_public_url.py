"""LANSTAGE_PUBLIC_URL is normalised before it is compared with a browser's Origin (issue #142)."""

from __future__ import annotations

import pytest
from conftest import World

from lanstage_admin.auth import Auth
from lanstage_admin.main import public_url
from lanstage_admin.urls import normalize_public_url


@pytest.mark.parametrize(
    ("raw", "normal"),
    [
        ("HTTPS://Admin.Example.TEST:443/", "https://admin.example.test"),
        ("http://Admin.example.test:80", "http://admin.example.test"),
        ("http://admin.example.test:8080/sub/", "http://admin.example.test:8080/sub"),
        ("https://admin.example.test:80", "https://admin.example.test:80"),
        ("http://[2001:DB8::1]:80/", "http://[2001:db8::1]"),
        ("http://192.0.2.10", "http://192.0.2.10"),
    ],
)
def test_public_url_is_normalised(raw: str, normal: str) -> None:
    assert normalize_public_url(raw) == normal


@pytest.mark.parametrize(
    "raw",
    [
        "ftp://admin.example.test",
        "admin.example.test",
        "https://",
        "https://admin.example.test:99999",
        "https://user@admin.example.test",
        "https://admin.example.test/?x=1",
        "https://admin.example.test/#top",
    ],
)
def test_bad_public_url_is_refused_at_start(raw: str, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("LANSTAGE_PUBLIC_URL", raw)
    with pytest.raises(SystemExit, match="LANSTAGE_PUBLIC_URL"):
        public_url()


def test_start_normalises_the_public_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("LANSTAGE_PUBLIC_URL", " HTTPS://Admin.Example.TEST:443/ ")
    assert public_url() == "https://admin.example.test"
    monkeypatch.setenv("LANSTAGE_PUBLIC_URL", "")
    assert public_url() is None


def test_auth_compares_origins_with_the_normalised_url(world: World) -> None:
    auth = Auth(world.store, world.auth.bus, "HTTPS://Admin.Example.TEST:443/", None)
    assert auth.public_origin == "https://admin.example.test"
    assert auth.secure_cookies


def test_start_warns_when_the_edge_cannot_match_the_public_url(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    # Caddy compares the raw value with "https://" + the request's host (deploy/Caddyfile): any
    # other spelling turns its http-to-https redirect off without a word (#1332).
    monkeypatch.setenv("LANSTAGE_PUBLIC_URL", "https://admin.example.test/")
    with caplog.at_level("WARNING", logger="lanstage.admin"):
        assert public_url() == "https://admin.example.test"
    assert [r.getMessage() for r in caplog.records] == [
        "LANSTAGE_PUBLIC_URL 'https://admin.example.test/' is not written as "
        "'https://admin.example.test': Caddy's redirect from plain http to https"
        " needs that exact form"
    ]


def test_start_is_quiet_about_a_public_url_written_as_browsers_spell_it(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    for raw in ("https://admin.example.test", "http://192.0.2.10"):
        monkeypatch.setenv("LANSTAGE_PUBLIC_URL", raw)
        with caplog.at_level("WARNING", logger="lanstage.admin"):
            public_url()
    assert caplog.records == []


@pytest.mark.parametrize(
    ("raw", "edge"),
    [
        ("https://admin.example.test:8443", "https://admin.example.test"),
        ("https://admin.example.test/x", "https://admin.example.test"),
        ("https://[2001:db8::1]:8443", "https://[2001:db8::1]"),
    ],
)
def test_start_warns_about_an_https_url_with_a_port_or_a_path(
    raw: str, edge: str, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    # Normalising keeps a port and a path, but Caddy's comparison never matches them.
    monkeypatch.setenv("LANSTAGE_PUBLIC_URL", raw)
    with caplog.at_level("WARNING", logger="lanstage.admin"):
        public_url()
    assert [r.getMessage() for r in caplog.records] == [
        f"LANSTAGE_PUBLIC_URL {raw!r} is not written as {edge!r}: Caddy's redirect from plain"
        " http to https needs that exact form"
    ]


def test_start_is_quiet_about_any_http_url(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    # There is no redirect to turn off for a plain http public URL.
    for raw in ("http://192.0.2.10/", "HTTP://Admin.Example.TEST:8080/sub/"):
        monkeypatch.setenv("LANSTAGE_PUBLIC_URL", raw)
        with caplog.at_level("WARNING", logger="lanstage.admin"):
            public_url()
    assert caplog.records == []
