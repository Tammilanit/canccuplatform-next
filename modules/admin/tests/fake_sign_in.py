"""Sign-in's outside parts, faked: Discord's OAuth endpoints and the tenants module's superadmin
record (#1301)."""

from __future__ import annotations

import base64
import hashlib
from dataclasses import dataclass, field
from urllib.parse import parse_qs

import httpx

from lanstage_admin.platform_sign_in import Flags


@dataclass
class FakeDiscord:
    """Discord's token and user endpoints; checks the PKCE verifier against the challenge."""

    users: dict[str, dict[str, object]] = field(default_factory=dict)
    challenges: dict[str, str] = field(default_factory=dict)
    token_requests: list[dict[str, list[str]]] = field(default_factory=list)

    def handler(self, request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/v10/oauth2/token":
            form = parse_qs(request.content.decode())
            self.token_requests.append(form)
            code = form["code"][0]
            verifier = form["code_verifier"][0].encode()
            digest = base64.urlsafe_b64encode(hashlib.sha256(verifier).digest()).rstrip(b"=")
            if code not in self.users or self.challenges.get(code) != digest.decode():
                return httpx.Response(400, json={"error": "invalid_grant"})
            return httpx.Response(200, json={"access_token": f"at-{code}", "token_type": "Bearer"})
        if request.url.path == "/api/v10/users/@me":
            code = request.headers["authorization"].removeprefix("Bearer at-")
            return httpx.Response(200, json=self.users[code])
        return httpx.Response(404)


@dataclass
class FakeSuperadmins:
    """The tenants module's superadmin record (`/internal/tenants/superadmins/…`, #1301): the
    Discord ids in `flagged` are superadmins; `down` stops it answering."""

    flagged: set[str] = field(default_factory=set)
    recorded: list[tuple[str, str, str, bool]] = field(default_factory=list)
    by_user: dict[str, Flags] = field(default_factory=dict)
    down: bool = False

    async def record(self, user_id: str, discord_id: str, name: str, mfa_enabled: bool) -> Flags:
        if self.down:
            raise httpx.ConnectError("tenants does not answer")
        self.recorded.append((user_id, discord_id, name, mfa_enabled))
        self.by_user[user_id] = Flags(discord_id in self.flagged, mfa_enabled)
        return self.by_user[user_id]

    async def flags(self, user_id: str) -> Flags:
        if self.down:
            raise httpx.ConnectError("tenants does not answer")
        return self.by_user.get(user_id, Flags(False, False))

    def remove(self, user_id: str) -> None:
        self.by_user[user_id] = Flags(False, self.by_user[user_id].mfa_enabled)
