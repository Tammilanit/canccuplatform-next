"""A command acting in a module as its person (D2 of the step 6 plan; contracts/admin.md, The
acting token): the bot asks admin for a minute-long token for the person, the event and the
module, then calls the module with it beside its own service identity. The module checks the
person's rights as for any session, so the bot never holds a right of its own and the module's
audit names the person."""

from __future__ import annotations

import logging
import os
import re
from collections.abc import Callable, Mapping
from typing import Any

import httpx
from lanstage_kit import ACTING_HEADER, ServiceIdentity, parse_error_body

from .framework import NeedsSignIn, NoRight, Refused, Unreachable, Upload

log = logging.getLogger("lanstage_bot.acting")

BOT_ADMIN_HEADER = "x-lanstage-bot-admin-key"
IDEMPOTENCY_HEADER = "idempotency-key"
_NEEDS_RIGHT = re.compile(r"needs right ([a-z][a-z0-9_]*\.[a-z0-9_.]+)")
TOKENS_PATH = "/internal/admin/acting-tokens"
# The request never reached a live server: a pooled connection the other end closed while idle
# answers RemoteProtocolError ("disconnected without sending a response") or fails to connect or
# write. One more try is safe for a read or a replace, a write keeping its idempotency key (#893).
# A timeout is not among them: the module may be working on it.
_DROPPED: tuple[type[httpx.HTTPError], ...] = (
    httpx.ConnectError,
    httpx.WriteError,
    httpx.RemoteProtocolError,
)
# A POST that may have arrived is not sent again: a module may commit it and drop the
# connection before answering, and not every module keeps the idempotency key (Screen's ticker
# windows do not), so a second try could make a second one. Only a connection never made is safe.
_NOT_SENT: tuple[type[httpx.HTTPError], ...] = (httpx.ConnectError,)


def module_url(module: str, env: Mapping[str, str] | None = None) -> str:
    """`LANSTAGE_<MODULE>_URL`, else the module's address on the stack's network."""
    source = os.environ if env is None else env
    return (source.get(f"LANSTAGE_{module.upper()}_URL") or f"http://{module}:8080").rstrip("/")


def unreachable(module: str, path: str, what: str) -> Unreachable:
    """The warning beside every Unreachable from a call (#893): the module, the path and the
    error's class or the status, never a header (the token, the keys)."""
    log.warning("%s unreachable at %s: %s", module, path, what)
    return Unreachable()


async def _send(
    http: httpx.AsyncClient,
    module: str,
    path: str,
    resend: tuple[type[httpx.HTTPError], ...] = _DROPPED,
    **request: Any,
) -> httpx.Response:
    for attempt in (1, 2):
        try:
            return await http.request(**request)
        except resend as exc:
            if attempt == 2:
                raise unreachable(module, path, type(exc).__name__) from exc
        except httpx.HTTPError as exc:
            raise unreachable(module, path, type(exc).__name__) from exc
    raise AssertionError("not reached")


def _code(response: httpx.Response) -> tuple[str, str]:
    try:
        parsed = parse_error_body(response.json())
    except ValueError:
        parsed = None
    return parsed or (f"http_{response.status_code}", "")


class ActingClient:
    def __init__(
        self,
        admin_url: str,
        identity: ServiceIdentity,
        bot_admin_key: bytes | None,
        http: httpx.AsyncClient,
        url_of: Callable[[str], str] = module_url,
    ) -> None:
        self._admin = admin_url.rstrip("/")
        self._identity = identity
        self._key = bot_admin_key
        self._http = http
        self._url_of = url_of

    async def _token(self, tenant: str, discord_user_id: str, module: str) -> str:
        if self._key is None:
            log.error("LANSTAGE_BOT_ADMIN_KEY is not set: a command cannot act for anyone")
            raise Unreachable()
        headers = {**self._identity.headers("admin"), BOT_ADMIN_HEADER: self._key.decode()}
        # Sent again on any drop: a second minute-long token is harmless.
        response = await _send(
            self._http,
            "admin",
            TOKENS_PATH,
            method="POST",
            url=f"{self._admin}{TOKENS_PATH}",
            params={"tenant_id": tenant},
            json={"discord_user_id": discord_user_id, "module": module},
            headers=headers,
        )
        if response.status_code == 201:
            return str(response.json()["token"])
        if response.status_code >= 500:
            raise unreachable("admin", TOKENS_PATH, f"HTTP {response.status_code}")
        code, _ = _code(response)
        if code in ("no_account", "not_a_member"):
            raise NeedsSignIn()
        # An error, not a warning: admin refusing the bot is the platform's setup, not a blip.
        log.error(
            "admin refused an acting token at %s (%s, %s)", TOKENS_PATH, response.status_code, code
        )
        raise Unreachable()

    async def call(
        self,
        *,
        tenant: str,
        host: str | None,
        discord_user_id: str,
        module: str,
        method: str,
        path: str,
        json: Any,
        idempotency_key: str,
    ) -> Any:
        """The module's JSON answer; raises NeedsSignIn, NoRight, Refused or Unreachable. `json`
        may be an `Upload`, sent as a multipart form."""
        if host is None:  # the module finds its event by the hostname alone
            raise unreachable(module, path, "the event has no hostname")
        token = await self._token(tenant, discord_user_id, module)
        headers = {
            **self._identity.headers(module),
            ACTING_HEADER: token,
            IDEMPOTENCY_HEADER: idempotency_key,
            "host": host,
        }
        body: dict[str, Any] = {"json": json}
        if isinstance(json, Upload):
            file = (json.filename, json.file, json.content_type)
            body = {"data": json.fields, "files": {"file": file}}
        response = await _send(
            self._http,
            module,
            path,
            _NOT_SENT if method == "POST" else _DROPPED,
            method=method,
            url=self._url_of(module) + path,
            headers=headers,
            **body,
        )
        if response.status_code >= 500:
            raise unreachable(module, path, f"HTTP {response.status_code}")
        if response.status_code >= 400:
            code, message = _code(response)
            if response.status_code == 401:
                # Admin minted the token, so the person has an account: a module's 401 is the
                # module's fault (#892: no service identity in its rights checker), not "sign in".
                log.error("module %s refused the acting token at %s (401, %s)", module, path, code)
                raise Unreachable()
            right = _NEEDS_RIGHT.search(message) if code == "missing_right" else None
            if right is not None:
                raise NoRight(right.group(1))
            raise Refused(code)
        return response.json() if response.content else None
