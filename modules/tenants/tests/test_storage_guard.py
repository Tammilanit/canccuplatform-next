"""The address guard and Test connection (plan #949 Task 3, Review Focus 6). A fake resolver and
the fake bucket: no network."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime

import pytest
from fake_s3 import FakeS3

from lanstage_tenants import s3, storage_guard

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
PUBLIC = "1.1.1.1"  # the documentation ranges (203.0.113.0/24) are not global


def resolver(answers: dict[str, list[str]]) -> storage_guard.Resolve:
    async def resolve(host: str) -> list[str]:
        return answers.get(host, [])

    return resolve


async def _check(
    target: s3.Target, answers: list[str], set_by: str = "event", refused: tuple[str, ...] = ()
) -> str:
    host = target.endpoint.split("://", 1)[1].split(":")[0].split("/")[0]
    return await storage_guard.check(
        target, set_by=set_by, resolve=resolver({host: answers}), refused_hosts=refused
    )


async def test_public_address_passes() -> None:
    assert await _check(TARGET, [PUBLIC]) == PUBLIC


@pytest.mark.parametrize(
    "address",
    [
        "127.0.0.1",
        "10.0.0.5",
        "172.18.0.3",  # a Docker network
        "192.168.1.10",
        "169.254.169.254",  # the cloud metadata address
        "100.100.1.1",  # CGNAT, Tailscale
        "::1",
        "fd7a:115c:a1e0::1",  # Tailscale's IPv6
        "fe80::1",
        "::ffff:10.0.0.5",
        "0.0.0.0",
        "224.0.0.1",
        "240.0.0.1",
    ],
)
async def test_private_addresses_refused(address: str) -> None:
    with pytest.raises(s3.S3Error) as caught:
        await _check(TARGET, [address])
    assert caught.value.code == "blocked"


async def test_name_with_one_private_answer_refused() -> None:
    with pytest.raises(s3.S3Error) as caught:
        await _check(TARGET, [PUBLIC, "10.0.0.5"])
    assert caught.value.code == "blocked"


@pytest.mark.parametrize(
    "endpoint", ["http://bucket.example.test", "https://bucket.example.test:8443"]
)
async def test_http_and_other_ports_refused_for_event(endpoint: str) -> None:
    with pytest.raises(s3.S3Error) as caught:
        await _check(replace(TARGET, endpoint=endpoint), [PUBLIC])
    assert caught.value.code == "blocked"


async def test_platform_hostname_refused() -> None:
    with pytest.raises(s3.S3Error) as caught:
        await _check(TARGET, [PUBLIC], refused=("bucket.example.test",))
    assert caught.value.code == "blocked"


async def test_platform_target_may_be_private() -> None:
    target = replace(TARGET, endpoint="http://minio.example.test:9000")
    assert await _check(target, ["10.0.0.5"], set_by="platform") == "10.0.0.5"


async def test_name_without_address_is_unreachable() -> None:
    with pytest.raises(s3.S3Error) as caught:
        await _check(TARGET, [])
    assert caught.value.code == "unreachable"


async def test_virtual_host_style_checks_the_bucket_name() -> None:
    target = replace(TARGET, path_style=False)
    resolve = resolver(
        {"events.bucket.example.test": ["10.0.0.5"], "bucket.example.test": [PUBLIC]}
    )
    with pytest.raises(s3.S3Error):
        await storage_guard.check(target, set_by="event", resolve=resolve)


async def _test(fake: FakeS3, answers: list[str] | None = None) -> dict[str, object]:
    async with fake.client() as client:
        return await storage_guard.connection_test(
            client,
            TARGET,
            set_by="event",
            resolve=resolver({"bucket.example.test": answers or [PUBLIC]}),
            refused_hosts=(),
            now=NOW,
        )


async def test_request_goes_to_checked_address() -> None:
    fake = FakeS3()
    assert await _test(fake) == {"ok": True}
    assert {s.url.split("/")[2] for s in fake.seen} == {PUBLIC}
    assert {s.host for s in fake.seen} == {"bucket.example.test"}
    assert {s.sni for s in fake.seen} == {"bucket.example.test"}


async def test_connection_test_steps() -> None:
    fake = FakeS3()
    assert await _test(fake) == {"ok": True}
    assert fake.methods() == ["PUT", "HEAD", "DELETE"]
    assert fake.seen[0].key.startswith("demo/lanstage-test/")
    assert fake.objects == {}

    assert await _test(FakeS3(fail={"PUT": 403})) == {"ok": False, "step": "put", "code": "denied"}

    short = FakeS3(size_offset=-1)
    assert await _test(short) == {"ok": False, "step": "head", "code": "integrity"}
    assert short.methods() == ["PUT", "HEAD", "DELETE"]
    assert short.objects == {}

    assert await _test(FakeS3(fail={"DELETE": 403})) == {
        "ok": False,
        "step": "delete",
        "code": "denied",
    }
    assert await _test(FakeS3(), ["10.0.0.5"]) == {
        "ok": False,
        "step": "resolve",
        "code": "blocked",
    }
    assert await _test(FakeS3(down=True)) == {"ok": False, "step": "put", "code": "unreachable"}


async def test_connection_test_refuses_an_etag_that_is_not_the_md5() -> None:
    # A bucket with KMS encryption answers another ETag: the mover could never check a copy there.
    kms = FakeS3(etag="0" * 32)
    assert await _test(kms) == {"ok": False, "step": "head", "code": "integrity"}
    assert kms.methods() == ["PUT", "HEAD", "DELETE"]
    assert kms.objects == {}
