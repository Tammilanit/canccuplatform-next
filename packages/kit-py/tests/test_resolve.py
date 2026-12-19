from __future__ import annotations

import itertools
from collections.abc import Awaitable, Callable

import httpx
import pytest

from lanstage_kit.access import TenantContext
from lanstage_kit.bus import Event
from lanstage_kit.config import ConfigError
from lanstage_kit.resolve import (
    IpMode,
    Resolution,
    TenantResolver,
    TenantsUnavailable,
    UnknownHost,
    normalize_host,
)

from .conftest import tenant_context

DEMO = tenant_context()
_ids = itertools.count()


class FakeTenants:
    """The tenants module's resolve endpoint: answers from `hosts`, records each asked host."""

    def __init__(self, hosts: dict[str, TenantContext]) -> None:
        self.hosts = hosts
        self.asked: list[str] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/internal/tenants/resolve"
        host = request.url.params.get("host", "")
        self.asked.append(host)
        ctx = self.hosts.get(host)
        if ctx is None:
            return httpx.Response(404, json={"error": {"code": "not_found", "message": "no"}})
        return httpx.Response(200, json=ctx)

    def http(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(transport=httpx.MockTransport(self))


def event(type: str, tenant: str | None = None) -> Event:
    return Event(
        id=f"e-{next(_ids)}",
        type=type,
        version=1,
        time="2026-01-01T00:00:00Z",
        source="tenants",
        tenant=tenant,
        data={},
    )


def loader(ctx: TenantContext | None) -> Callable[[], Awaitable[TenantContext | None]]:
    async def load() -> TenantContext | None:
        return ctx

    return load


def test_normalize_host_lowercases_and_drops_the_port_and_a_trailing_dot() -> None:
    assert normalize_host("Demo.Example.org:8443") == "demo.example.org"
    assert normalize_host("demo.example.org.") == "demo.example.org"
    assert normalize_host("[2001:db8::1]:80") == "2001:db8::1"
    assert normalize_host("2001:db8::1") == "2001:db8::1"
    assert normalize_host("192.0.2.1:80") == "192.0.2.1"
    assert normalize_host("") is None
    assert normalize_host(None) is None


async def test_resolves_a_registered_host_through_the_tenants_api_and_caches_it() -> None:
    tenants = FakeTenants({"demo.example.org": DEMO})
    resolver = TenantResolver("http://tenants:8000/", http=tenants.http())
    assert await resolver.resolve("Demo.example.org:443") == Resolution("tenant", DEMO)
    await resolver.resolve("demo.example.org")
    assert tenants.asked == ["demo.example.org"]


async def test_gives_an_unknown_host_404_with_no_detail() -> None:
    resolver = TenantResolver("http://t", http=FakeTenants({}).http())
    with pytest.raises(UnknownHost) as caught:
        await resolver.resolve("nope.example.org")
    assert caught.value.status == 404
    assert caught.value.to_body() == {"error": {"code": "not_found", "message": "Not found."}}
    with pytest.raises(UnknownHost):
        await resolver.resolve(None)


async def test_answers_503_when_the_tenants_module_cannot_be_reached() -> None:
    def refuse(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("ECONNREFUSED", request=request)

    resolver = TenantResolver(
        "http://t", http=httpx.AsyncClient(transport=httpx.MockTransport(refuse))
    )
    with pytest.raises(TenantsUnavailable) as caught:
        await resolver.resolve("demo.example.org")
    assert caught.value.status == 503


async def test_answers_503_when_the_tenants_module_fails() -> None:
    resolver = TenantResolver(
        "http://t",
        http=httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(500))),
    )
    with pytest.raises(TenantsUnavailable, match="500"):
        await resolver.resolve("demo.example.org")


async def test_drops_the_cache_on_tenants_events() -> None:
    tenants = FakeTenants({"demo.example.org": DEMO})
    resolver = TenantResolver("http://t", http=tenants.http())
    await resolver.resolve("demo.example.org")
    resolver.handle_event(event("tenants.flags.changed", "other"))
    await resolver.resolve("demo.example.org")
    resolver.handle_event(event("tenants.flags.changed", "demo"))
    await resolver.resolve("demo.example.org")
    resolver.handle_event(event("tenants.hostname.changed"))
    await resolver.resolve("demo.example.org")
    assert len(tenants.asked) == 3


async def test_expires_cached_answers_also_unknown_hosts() -> None:
    now = 0.0
    tenants = FakeTenants({})
    resolver = TenantResolver("http://t", http=tenants.http(), now=lambda: now)
    for _ in range(2):
        with pytest.raises(UnknownHost):
            await resolver.resolve("x.example.org")
    now = 31.0
    with pytest.raises(UnknownHost):
        await resolver.resolve("x.example.org")
    assert len(tenants.asked) == 2


async def test_keeps_the_platforms_own_hostnames_outside_resolution() -> None:
    tenants = FakeTenants({})
    resolver = TenantResolver(
        "http://t",
        http=tenants.http(),
        platform_hosts=["Sign-in.example.org", "admin.example.org"],
    )
    assert await resolver.resolve("sign-in.example.org:443") == Resolution(
        "platform", host="sign-in.example.org"
    )
    assert tenants.asked == []


async def test_ip_mode_serves_the_demo_tenant_on_an_ip_literal_while_dev() -> None:
    tenants = FakeTenants({})
    resolver = TenantResolver(
        "http://t", http=tenants.http(), ip_mode=IpMode(version="dev", load=loader(DEMO))
    )
    assert await resolver.resolve("192.0.2.1:80") == Resolution("tenant", DEMO)
    assert await resolver.resolve("[2001:db8::1]") == Resolution("tenant", DEMO)
    assert tenants.asked == []


async def test_ip_mode_never_applies_to_a_hostname() -> None:
    resolver = TenantResolver(
        "http://t", http=FakeTenants({}).http(), ip_mode=IpMode(version="dev", load=loader(DEMO))
    )
    with pytest.raises(UnknownHost):
        await resolver.resolve("unregistered.example.org")


def test_ip_mode_refuses_to_start_on_a_release_version() -> None:
    with pytest.raises(ConfigError):
        TenantResolver("http://t", ip_mode=IpMode(version="v1.2.0", load=loader(DEMO)))


async def test_ip_mode_gives_404_when_the_loader_declines_or_returns_another_tenant() -> None:
    none = TenantResolver("http://t", ip_mode=IpMode(version="dev", load=loader(None)))
    with pytest.raises(UnknownHost):
        await none.resolve("192.0.2.1")
    other = TenantResolver(
        "http://t",
        ip_mode=IpMode(version="dev", load=loader(tenant_context(tenant_id="real-event"))),
    )
    with pytest.raises(UnknownHost):
        await other.resolve("192.0.2.1")


async def test_without_ip_mode_an_ip_literal_is_an_unknown_host() -> None:
    tenants = FakeTenants({})
    resolver = TenantResolver("http://t", http=tenants.http())
    with pytest.raises(UnknownHost):
        await resolver.resolve("192.0.2.1")
    assert tenants.asked == []


async def test_keeps_the_cache_bounded_and_drops_expired_entries() -> None:
    now = 0.0
    resolver = TenantResolver(
        "http://t", http=FakeTenants({}).http(), max_entries=3, now=lambda: now
    )
    for i in range(10):
        with pytest.raises(UnknownHost):
            await resolver.resolve(f"x{i}.example.org")
    assert resolver.cache_size == 3
    now = 31.0
    with pytest.raises(UnknownHost):
        await resolver.resolve("x9.example.org")
    assert resolver.cache_size == 3


@pytest.mark.parametrize("body", [{}, {"tenant_id": "../x"}, []])
async def test_answers_503_for_a_context_without_a_valid_tenant_id(body: object) -> None:
    http = httpx.AsyncClient(
        transport=httpx.MockTransport(lambda _: httpx.Response(200, json=body))
    )
    with pytest.raises(TenantsUnavailable):
        await TenantResolver("http://t", http=http).resolve("demo.example.org")


async def test_forgets_unknown_hosts_on_any_tenants_event() -> None:
    tenants = FakeTenants({})
    resolver = TenantResolver("http://t", http=tenants.http())
    with pytest.raises(UnknownHost):
        await resolver.resolve("new.example.org")
    tenants.hosts["new.example.org"] = DEMO
    resolver.handle_event(event("tenants.flags.changed", "other"))
    assert await resolver.resolve("new.example.org") == Resolution("tenant", DEMO)


class FakeIpMode:
    """The tenants module's IP-mode endpoint, which applies the demo-only rule itself."""

    def __init__(self, status: int, body: object = None) -> None:
        self.status, self.body = status, body
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        assert request.url.path == "/internal/tenants/ip-mode"
        return httpx.Response(self.status, json=self.body)


async def test_ip_mode_asks_the_tenants_module_signed_when_no_loader_is_given() -> None:
    from lanstage_kit import SERVICE_HEADER, ServiceIdentity

    key = b"k" * 32
    tenants = FakeIpMode(200, DEMO)
    resolver = TenantResolver(
        "http://t",
        http=httpx.AsyncClient(transport=httpx.MockTransport(tenants)),
        ip_mode=IpMode(version="dev"),
        service=ServiceIdentity("admin", key),
    )
    assert (await resolver.resolve("192.0.2.1")).context == DEMO
    signed = tenants.requests[0].headers[SERVICE_HEADER]
    assert ServiceIdentity("tenants", key).verify(signed) == "admin"


@pytest.mark.parametrize(
    ("status", "body"), [(404, None), (200, tenant_context(tenant_id="real-event"))]
)
async def test_ip_mode_endpoint_declining_or_naming_another_tenant_is_404(
    status: int, body: object
) -> None:
    resolver = TenantResolver(
        "http://t",
        http=httpx.AsyncClient(transport=httpx.MockTransport(FakeIpMode(status, body))),
        ip_mode=IpMode(version="dev"),
    )
    with pytest.raises(UnknownHost):
        await resolver.resolve("192.0.2.1")


async def test_ip_mode_endpoint_failing_is_503() -> None:
    resolver = TenantResolver(
        "http://t",
        http=httpx.AsyncClient(transport=httpx.MockTransport(FakeIpMode(500))),
        ip_mode=IpMode(version="dev"),
    )
    with pytest.raises(TenantsUnavailable):
        await resolver.resolve("192.0.2.1")


async def test_resolve_lookups_carry_the_service_identity() -> None:
    from lanstage_kit import SERVICE_HEADER, ServiceIdentity

    seen: list[httpx.Request] = []

    def answer(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json=DEMO)

    resolver = TenantResolver(
        "http://t",
        http=httpx.AsyncClient(transport=httpx.MockTransport(answer)),
        service=ServiceIdentity("screen", b"k" * 32),
    )
    await resolver.resolve("demo.example.org")
    assert seen[0].headers[SERVICE_HEADER].startswith("v1.screen.tenants.")


def by_id_resolver(
    answer: Callable[[httpx.Request], httpx.Response], seen: list[httpx.Request]
) -> TenantResolver:
    from lanstage_kit import ServiceIdentity

    def record(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return answer(request)

    return TenantResolver(
        "http://t",
        http=httpx.AsyncClient(transport=httpx.MockTransport(record)),
        service=ServiceIdentity("screen", b"k" * 32),
    )


async def test_by_id_asks_the_tenants_module_signed_and_never_caches() -> None:
    from lanstage_kit import SERVICE_HEADER

    seen: list[httpx.Request] = []
    archived = tenant_context(tenant_id="old-event", status="archived")
    resolver = by_id_resolver(lambda _: httpx.Response(200, json=archived), seen)
    assert await resolver.by_id("old-event") == archived
    assert await resolver.by_id("old-event") == archived
    assert [r.url.path for r in seen] == ["/internal/tenants/tenants/old-event"] * 2
    assert seen[0].headers[SERVICE_HEADER].startswith("v1.screen.tenants.")


async def test_by_id_is_none_for_an_unknown_id_and_never_asks_for_a_malformed_one() -> None:
    seen: list[httpx.Request] = []
    resolver = by_id_resolver(lambda _: httpx.Response(404, json={}), seen)
    assert await resolver.by_id("gone-event") is None
    assert await resolver.by_id("../resolve") is None
    assert len(seen) == 1


@pytest.mark.parametrize(
    "answer",
    [
        # G1 answers only 200 or 404: a 400 is a fault, as in kit-ts, never an unknown id.
        httpx.Response(400, json={}),
        httpx.Response(500),
        httpx.Response(200, json=tenant_context(tenant_id="other-event")),
    ],
)
async def test_by_id_failing_or_naming_another_tenant_is_503(answer: httpx.Response) -> None:
    resolver = by_id_resolver(lambda _: answer, [])
    with pytest.raises(TenantsUnavailable):
        await resolver.by_id("old-event")
