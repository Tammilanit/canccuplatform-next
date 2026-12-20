"""The SigV4 client (plan #949 Task 1, Q5 A): pinned by the examples AWS publishes."""

from __future__ import annotations

from datetime import UTC, datetime

import httpx
import pytest
from fake_s3 import FakeS3

from lanstage_tenants import s3

# The AWS Signature Version 4 documentation's example credentials and time
# (docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html and
# sigv4-query-string-auth.html).
AWS = s3.Target(
    endpoint="https://s3.amazonaws.com",
    region="us-east-1",
    bucket="examplebucket",
    prefix="",
    path_style=False,
    access_key_id="AKIAIOSFODNN7EXAMPLE",
    secret="wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
)
AWS_NOW = datetime(2013, 5, 24, tzinfo=UTC)
EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
NOW = datetime(2026, 12, 8, 12, tzinfo=UTC)
TARGET = s3.Target(
    endpoint="https://bucket.example.test",
    region="eu-north-1",
    bucket="events",
    prefix="demo/",
    path_style=True,
    access_key_id="AKID",
    secret="very-secret-key",
)


def test_signature_matches_aws_example() -> None:
    headers = s3.sign_headers(
        AWS,
        "GET",
        "test.txt",
        {"range": "bytes=0-9"},
        AWS_NOW,
        payload_hash=EMPTY_SHA256,
    )
    assert headers["host"] == "examplebucket.s3.amazonaws.com"
    assert headers["authorization"] == (
        "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,"
        "SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,"
        "Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"
    )


def test_presign_matches_aws_example() -> None:
    url = s3.presign_get(AWS, "test.txt", AWS_NOW, expires=86400)
    assert url.startswith("https://examplebucket.s3.amazonaws.com/test.txt?")
    assert "X-Amz-Algorithm=AWS4-HMAC-SHA256" in url
    assert "X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request" in url
    assert url.endswith(
        "X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"
    )


def test_object_key_mirrors_the_files_tree() -> None:
    assert s3.object_key(TARGET, "screen", "assets/ab/cd.png") == "demo/screen/assets/ab/cd.png"


async def _body(data: bytes):  # type: ignore[no-untyped-def]
    yield data


async def test_put_and_head_against_the_fake() -> None:
    fake = FakeS3()
    async with fake.client() as client:
        etag = await s3.put(client, TARGET, "demo/screen/a.png", _body(b"hello"), 5, NOW)
        assert etag == "5d41402abc4b2a76b9719d911017c592"
        assert await s3.head(client, TARGET, "demo/screen/a.png", NOW) == 5
        assert await s3.head(client, TARGET, "demo/screen/none.png", NOW) is None
        await s3.delete(client, TARGET, "demo/screen/a.png", NOW)
    assert fake.objects == {}
    assert fake.seen[0].url == "https://bucket.example.test/events/demo/screen/a.png"
    assert fake.seen[0].host == "bucket.example.test"


async def test_virtual_host_style_url() -> None:
    fake = FakeS3(path_style=False)
    target = s3.Target(**{**TARGET.__dict__, "path_style": False})
    async with fake.client() as client:
        await s3.put(client, target, "k.txt", _body(b"x"), 1, NOW)
    assert fake.seen[0].url == "https://events.bucket.example.test/k.txt"


async def test_unreachable_maps_to_code() -> None:
    fake = FakeS3(down=True)
    async with fake.client() as client:
        with pytest.raises(s3.S3Error) as caught:
            await s3.head(client, TARGET, "k", NOW)
    assert caught.value.code == "unreachable"


async def test_403_maps_to_denied() -> None:
    fake = FakeS3(fail={"PUT": 403})
    async with fake.client() as client:
        with pytest.raises(s3.S3Error) as caught:
            await s3.put(client, TARGET, "k", _body(b"x"), 1, NOW)
    assert caught.value.code == "denied"


async def test_no_such_bucket_maps_to_code() -> None:
    fake = FakeS3(fail={"PUT": 404})
    async with fake.client() as client:
        with pytest.raises(s3.S3Error) as caught:
            await s3.put(client, TARGET, "k", _body(b"x"), 1, NOW)
    assert caught.value.code == "no_bucket"


async def test_redirect_is_not_followed() -> None:
    seen: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url))
        return httpx.Response(307, headers={"Location": "http://tenants:8080/internal/x"})

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(handler), follow_redirects=True
    ) as client:
        with pytest.raises(s3.S3Error) as caught:
            await s3.delete(client, TARGET, "k", NOW)
    assert caught.value.code == "failed"
    assert seen == ["https://bucket.example.test/events/k"]


async def test_request_goes_to_given_address() -> None:
    fake = FakeS3()
    async with fake.client() as client:
        await s3.head(client, TARGET, "k", NOW, address="203.0.113.7")
        await s3.head(client, TARGET, "k", NOW, address="2001:db8::7")
    assert fake.seen[0].url == "https://203.0.113.7/events/k"
    assert fake.seen[1].url == "https://[2001:db8::7]/events/k"
    assert {s.host for s in fake.seen} == {"bucket.example.test"}
    assert {s.sni for s in fake.seen} == {"bucket.example.test"}


def test_target_repr_hides_secret() -> None:
    assert "very-secret-key" not in repr(TARGET)
    assert "very-secret-key" not in str(TARGET)
