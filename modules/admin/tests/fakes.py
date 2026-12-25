"""The owners admin's pages call, faked: tenants' event API, Screen's zone list (#782) and
theming's current theme (#1522)."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

import httpx
from lanstage_kit import KitError, ServiceIdentity

from lanstage_admin.alert_clients import LiveEvent
from lanstage_admin.fix_clients import FixClients


@dataclass
class FakeTenants:
    """Tenants' event API as admin's pages call it: `/api/tenants/current` (the full event while
    `full`, as to an event admin, else the public fields), its venue info, floor plan, flags,
    hostnames, venue, storage and its target; `refuse` answers the next write, `down` paths never
    answer; `tested` is what Test connection answers (#949)."""

    admin_access: str = "internet"
    screen_access: str = "internet"
    status: str = "live"
    revision: int = 3
    full: bool = True
    refuse: tuple[int, str] | None = None
    refused_error: dict[str, object] = field(default_factory=dict)
    seen: list[httpx.Request] = field(default_factory=list)
    down: set[str] = field(default_factory=set)
    status_of: dict[str, int] = field(default_factory=dict)
    event: dict[str, object] = field(
        default_factory=lambda: {
            "name": "Demo Event",
            "short_name": "Demo",
            "description": "A weekend of games.",
            "contact_user_id": None,
            "series_id": None,
            "time_zone": "Europe/Helsinki",
            "starts_at": "2026-12-04T15:00:00Z",
            "ends_at": "2026-12-06T12:00:00Z",
            "membership": "open",
            "info_page_mode": "public",
            "presence_delete_at": None,
        }
    )
    venue_info: dict[str, object] = field(
        default_factory=lambda: {
            "venue_id": "v-demo",
            "address": "1 Demo Street",
            "house_rules": "Be kind.",
            "wifi": [
                {"ssid": "Demo-Guest", "password": None, "note": None, "visibility": "public"}
            ],
            "floor_plan": None,
            "revision": 2,
        }
    )
    flags: dict[str, bool] = field(
        default_factory=lambda: {"pizza.enabled": True, "screen.photos": False, "screen.web": True}
    )
    flags_version: int = 4
    plan: tuple[str, bytes] | None = None
    target: dict[str, object] = field(default_factory=lambda: {"kind": "platform", "version": 0})
    remote: dict[str, object] | None = None
    tested: dict[str, object] = field(
        default_factory=lambda: {"ok": True, "tested_at": "2026-12-05T16:02:00Z"}
    )

    def body(self) -> dict[str, object]:
        body: dict[str, object] = {"id": "demo", "status": self.status} | {
            k: v
            for k, v in self.event.items()
            if k not in ("contact_user_id", "presence_delete_at", "series_id")
        }
        if self.full:
            body |= {
                "revision": self.revision,
                "admin_access": self.admin_access,
                "screen_access": self.screen_access,
                "contact_user_id": self.event["contact_user_id"],
                "presence_delete_at": self.event["presence_delete_at"],
                "series_id": self.event["series_id"],
            }
        return body

    def reads(self, path: str) -> object:
        return {
            "/api/tenants/current": self.body(),
            "/api/tenants/current/venue-info": self.venue_info,
            "/api/tenants/current/flags": {
                "flags_version": self.flags_version,
                "flags": self.flags,
            },
            "/api/tenants/current/hostnames": {
                "hostnames": [
                    {
                        "hostname": "admin.example.test",
                        "kind": "custom",
                        "status": "active",
                        "primary": True,
                    },
                    {
                        "hostname": "demo.platform.test",
                        "kind": "platform",
                        "status": "active",
                        "primary": False,
                    },
                ]
            },
            "/api/tenants/current/venue": {
                "id": "v-demo",
                "name": "Demo Hall",
                "addresses": ["192.0.2.0/24"],
            },
            "/api/tenants/current/storage": {
                "quota_bytes": 2147483648,
                "used_bytes": 1288490189,
                "modules": {},
                "remote": self.remote,
            },
            "/api/tenants/current/storage/target": self.target,
        }.get(path)

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.seen.append(request)
        path = request.url.path
        if path in self.down:
            raise httpx.ConnectError("tenants is down", request=request)
        if request.method == "GET" and path in self.status_of:
            return httpx.Response(
                self.status_of[path], json={"error": {"code": "refused", "message": "x"}}
            )
        if request.method == "GET":
            found = self.reads(path)
            if found is None:
                return httpx.Response(404, json={"error": {"code": "not_found", "message": "x"}})
            return httpx.Response(200, json=found)
        if self.refuse is not None:
            status, code = self.refuse
            self.refuse = None
            error = {"code": code, "message": "raw detail"} | self.refused_error
            return httpx.Response(status, json={"error": error})
        conflict = httpx.Response(
            409, json={"error": {"code": "version_conflict", "message": "changed meanwhile"}}
        )
        if path.endswith("/floor-plan"):
            self.plan = (request.headers["content-type"], request.content)
            self.venue_info["floor_plan"] = {"content_type": "image/png", "updated_at": "x"}
            return httpx.Response(200, json=self.venue_info)
        body = json.loads(request.content)
        if path == "/api/tenants/current/status":
            if body["revision"] != self.revision:
                return conflict
            self.status, self.revision = body["status"], self.revision + 1
            return httpx.Response(200, json=self.body())
        if path.endswith("/storage/target/test"):
            return httpx.Response(200, json=self.tested)
        if path.endswith("/storage/target"):
            if body["version"] != self.target["version"]:
                return conflict
            setting = {k: v for k, v in body.items() if k not in ("version", "secret")}
            if setting["kind"] == "s3":
                version = int(str(self.target["version"])) + 1
                setting |= {"secret_set": True, "set_by": "event", "version": version}
            self.target = setting | {"version": setting.get("version", 0)}
            return httpx.Response(200, json=self.target)
        if path.endswith("/venue-info"):
            if body["revision"] != self.venue_info["revision"]:
                return conflict
            self.venue_info |= {k: v for k, v in body.items() if k != "revision"}
            self.venue_info["revision"] = body["revision"] + 1
            return httpx.Response(200, json=self.venue_info)
        if path.endswith("/flags"):
            if body["flags_version"] != self.flags_version:
                return conflict
            self.flags |= body["flags"]
            self.flags_version += 1
            return httpx.Response(
                200, json={"flags_version": self.flags_version, "flags": self.flags}
            )
        if body["revision"] != self.revision:
            return conflict
        self.admin_access = body.get("admin_access", self.admin_access)
        self.screen_access = body.get("screen_access", self.screen_access)
        self.event |= {k: v for k, v in body.items() if k in self.event}
        self.revision += 1
        return httpx.Response(200, json=self.body())


@dataclass
class FakeScreen:
    """Screen's `GET /internal/screen/zones` for the admin home; `down` never answers."""

    zones: list[dict[str, str]] = field(
        default_factory=lambda: [
            {"key": "main", "name": "Main hall"},
            {"key": "stage", "name": "Stage"},
        ]
    )
    down: bool = False
    seen: list[httpx.Request] = field(default_factory=list)

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.seen.append(request)
        if self.down:
            raise httpx.ConnectTimeout("screen is down", request=request)
        return httpx.Response(200, json={"zones": self.zones})


@dataclass
class FakeTheming:
    """Theming's `GET /api/theming/current`, as the Event page's Look reads it (#1522), in the
    platform's default colours; `down` never answers."""

    current: dict[str, Any] = field(
        default_factory=lambda: {
            "revision": 2,
            "name": "Level up",
            "tokens": {
                "colors": {
                    "background": "#0b0d1a",
                    "surface": "#161a2e",
                    "border": "#343c66",
                    "text": "#f3f5ff",
                    "primary": "#3ddcff",
                    "accent": "#b98cff",
                }
            },
        }
    )
    down: bool = False
    seen: list[httpx.Request] = field(default_factory=list)

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.seen.append(request)
        if self.down:
            raise httpx.ConnectTimeout("theming is down", request=request)
        if request.url.path != "/api/theming/current":
            return httpx.Response(404, json={"error": {"code": "not_found", "message": "no"}})
        return httpx.Response(200, json=self.current)


@dataclass
class FakeOthers:
    """What the alert engine reads from other parts (alert_clients.OtherParts): the live events,
    which are quiet now, and each event's storage."""

    live_events: dict[str, LiveEvent] = field(default_factory=dict)
    quiet_events: set[str] = field(default_factory=set)
    used: dict[str, tuple[int, int]] = field(default_factory=dict)

    async def live(self) -> dict[str, LiveEvent]:
        return self.live_events

    async def quiet(self, tenant: str) -> bool:
        return tenant in self.quiet_events

    async def storage(self, tenant: str) -> tuple[int, int] | None:
        return self.used.get(tenant)


@dataclass
class FakeClients(FixClients):
    calls: list[tuple[Any, ...]] = field(default_factory=list)
    running: dict[str, list[str]] = field(default_factory=dict)
    refuse: dict[str, Exception] = field(default_factory=dict)
    unread: set[str] = field(default_factory=set)  # the guard's reads that do not answer

    def __post_init__(self) -> None:
        super().__init__(
            {m: f"http://{m}" for m in ("ops", "screen", "bot", "moments", "tournament")},
            ServiceIdentity("admin", b"k" * 32),
            httpx.AsyncClient(),
        )

    def _done(self, *call: Any) -> None:
        self.calls.append(call)
        if call[0] in self.refuse:
            raise self.refuse[call[0]]

    async def restart(self, part: str) -> dict[str, Any]:
        self._done("restart", part)
        return {"state": "running"}

    async def screen_command(
        self, tenant: str, device: str, command: str, actor: str | None
    ) -> None:
        self._done("screen", tenant, device, command, actor)

    async def reconnect(self, tenant: str) -> None:
        self._done("reconnect", tenant)

    async def logs(self, part: str, lines: int = 200) -> list[dict[str, Any]]:
        self._done("logs", part)
        return [{"at": "2026-12-21T18:00:01Z", "text": "listening on :8080"}]

    async def on_air(self, tenant: str, down: str | None = None) -> list[str]:
        if "on_air" in self.refuse:
            raise self.refuse["on_air"]
        if self.unread - {down}:
            raise KitError("no answer", status=503, code=f"{min(self.unread)}_unavailable")
        return self.running.get(tenant, [])


def _at(hhmm: str) -> str:
    return f"2026-11-07T{hhmm}:00Z"  # the tests' day (conftest.START is 12:00 UTC)


def check(
    id: str,
    name: str,
    *,
    ready: bool = True,
    severity: str = "minor",
    read: str = "",
    fix: str = "",
) -> dict[str, object]:
    """One readiness check as a part answers it (lanstage_kit.readiness, #1599)."""
    right = read or f"{id.split('.')[0]}.read"
    return {
        "id": id,
        "name": name,
        "severity": severity,
        "ready": ready,
        "text": f"{name.capitalize()} is not ready",
        "why": f"Why {name} matters.",
        "read_right": right,
        "fix": {"href": f"/fix/{id}", "label": f"Fix {name}", "right": fix or right},
    }


def ready_everywhere() -> dict[str, list[dict[str, object]]]:
    """Every part's checks, all ready, read and fixed with rights an event admin holds."""
    return {
        "screen": [check("screen.zones", "screens", read="screen.devices.read")],
        "agenda": [
            check("agenda.items", "run of show", read="agenda.items.write"),
            check("agenda.ends", "end times", read="agenda.crew.read"),
        ],
        "theming": [check("theming.published", "theme", read="theming.theme.write")],
        "bot": [
            check("bot.discord", "Discord", read="bot.connection.read"),
            check("bot.channels", "bot's channels", read="bot.connection.read"),
        ],
        "tenants": [
            check("tenants.wifi", "Wi-Fi", read="tenants.venue_info.write"),
            check("tenants.doors", "doors' time", read="tenants.event.write"),
        ],
    }


def _item(key: str, start: str, end: str | None = None, **more: object) -> dict[str, object]:
    return {
        "id": key,
        "title": key.capitalize(),
        "kind": "other",
        "starts_at": _at(start),
        "ends_at": _at(end) if end else None,
        "planned_starts_at": _at(start),
        "planned_ends_at": _at(end) if end else None,
        "delay_minutes": 0,
        "location": None,
        "zone": None,
        "visibility": "public",
        "status": "scheduled",
        "links": {},
        "revision": 1,
        **more,
    }


@dataclass
class FakeParts:
    """What the control center and the crew desk read as admin's service (#744): the agenda's
    items and each part's status; a part in `down` never answers."""

    items: list[dict[str, object]] = field(
        default_factory=lambda: [
            _item("doors", "09:00"),
            _item(
                "group",
                "11:00",
                "13:00",
                location="Main hall",
                links={"tournament_session_id": "s1"},
                managed_by="tournament",
            ),
            _item("dinner", "14:30", "15:30", location="Food table"),
            _item("raffle", "16:00", links={"moment_id": "m1"}),
            _item("briefing", "17:00", visibility="crew"),
        ]
    )
    status: dict[str, dict[str, object]] = field(
        default_factory=lambda: {
            "screen": {"devices": 8, "online": 7},
            "pizza": {"open_orders": 2, "next_close_at": _at("12:30")},
            "tournament": {"sessions_running": 1, "next_session_at": None},
            "moments": {"on_air": 1, "next_announcement_at": None},
            "notify": {"push_subscriptions": 212, "last_push_at": _at("11:55"), "checked_in": 84},
            "games": {"playing": 14, "counted_at": _at("11:59")},
            "bot": {"client": "ready", "guild_bound": True},
        }
    )
    down: set[str] = field(default_factory=set)
    seen: list[httpx.Request] = field(default_factory=list)
    readiness: dict[str, list[dict[str, object]]] = field(default_factory=ready_everywhere)

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.seen.append(request)
        module = request.url.host
        if module in self.down:
            raise httpx.ConnectTimeout(f"{module} is down", request=request)
        path = request.url.path
        if path == "/internal/agenda/items":
            return httpx.Response(200, json={"agenda_version": 7, "items": self.items})
        if path == f"/internal/{module}/status" and module in self.status:
            return httpx.Response(200, json=self.status[module])
        if path == f"/internal/{module}/readiness" and module in self.readiness:
            return httpx.Response(200, json={"checks": self.readiness[module]})
        return httpx.Response(404, json={"error": {"code": "not_found", "message": path}})
