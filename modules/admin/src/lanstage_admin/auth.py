"""Sign-in logic: the first-run code, the Discord round trip, sessions, roles and rights.

Built to fit the central sign-in host of step 2b (#52, 0013 item 10) rather than be redone
there: OAuth `state` bound to the browser plus PKCE, absolute URLs only from LANSTAGE_PUBLIC_URL
(never from `Host`), opaque host-only session cookies, idle and absolute expiry, a new session
on every sign-in.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import logging
import secrets
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING
from urllib.parse import urlsplit

from lanstage_kit import Bus, Event, KitError, NotSignedIn
from lanstage_kit.rights import Session

from .acting import Acting
from .auth_db import AuthStore, Flow, Person, User, new_user_id
from .dev_sign_in_db import DevStore
from .discord import Discord, DiscordFailed, DiscordUser
from .look_db import LookStore, MemoryLookStore
from .roles import ROLE_RIGHTS
from .urls import normalize_public_url, safe_return_path

if TYPE_CHECKING:  # platform_sign_in.py reads the dev sign-in's guard, which imports this module
    from .platform_sign_in import Platform

log = logging.getLogger("lanstage.admin")

IDLE = timedelta(hours=4)
ABSOLUTE = timedelta(hours=24)
FLOW_LIFETIME = timedelta(minutes=10)
# Writing last_seen_at on every rights check would turn each read into a write.
TOUCH_AFTER = timedelta(minutes=1)
# No 0/O, 1/I/L or 8: the code is read from a log and typed by hand. 12 of 30 symbols ≈ 59 bits.
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ2345679"
CODE_LENGTH = 12
# The actor of a deleted user's admin.rights.changed: tenants' event names no one who deleted.
DELETED_BY = "user-deleted"


class SignInFailed(KitError):
    status = 400
    code = "sign_in_failed"


class FirstRunClosed(KitError):
    status = 409
    code = "first_run_closed"


class BadRole(KitError):
    status = 400
    code = "bad_role"


class UnknownUser(KitError):
    status = 404
    code = "not_found"


class SignInUnavailable(KitError):
    status = 503
    code = "sign_in_unavailable"


def digest(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def normalize_code(raw: str) -> str:
    return "".join(c for c in raw.upper() if c.isalnum())


def _iso(moment: datetime) -> str:
    return moment.astimezone(UTC).isoformat().replace("+00:00", "Z")


class Auth:
    def __init__(
        self,
        store: AuthStore,
        bus: Bus,
        public_url: str | None,
        discord: Discord | None,
        *,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        on_session_end: Callable[[str], None] = lambda session_id: None,
        acting: Acting | None = None,
        dev: DevStore | None = None,
        platform: Platform | None = None,
        looks: LookStore | None = None,
    ) -> None:
        self.store = store
        self.looks = looks or MemoryLookStore()
        """Each person's own look (look_db.py, #1600)."""
        self.acting = acting
        """The acting tokens of commands in Discord (acting.py)."""
        self.dev = dev
        """The dev sign-in's grants (dev_sign_in.py): main.py passes it only while the version is
        dev, so outside dev a grant row counts for nothing."""
        self.platform = platform
        """The superadmin hostname's sign-in (platform_sign_in.py); None without the hostname."""
        self.bus = bus
        self.public_url = normalize_public_url(public_url) if public_url else None
        self.discord = discord
        self._now = now
        # Admin's own RightsChecker caches answers for up to 30 s; an ended session must
        # leave that cache at once, or a copied cookie keeps working after sign-out.
        self._on_session_end = on_session_end

    def now(self) -> datetime:
        return self._now()

    @property
    def public_origin(self) -> str | None:
        if not self.public_url:
            return None
        parts = urlsplit(self.public_url)
        return f"{parts.scheme}://{parts.netloc}"

    @property
    def secure_cookies(self) -> bool:
        return bool(self.public_url and self.public_url.startswith("https://"))

    # first-run code
    async def issue_first_run_code(self) -> str | None:
        """A new code while there is no owner (each start replaces the last); logs it."""
        code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
        if not await self.store.set_first_run_code(digest(code), self._now()):
            return None
        shown = "-".join(code[i : i + 4] for i in range(0, CODE_LENGTH, 4))
        where = f"{self.public_url}/admin/first-run" if self.public_url else "/admin/first-run"
        # Printing the code is the point: whoever can read admin's log may become the owner.
        log.warning(
            "first-run code: %s - open %s and sign in with Discord to become the owner;"
            " a restart replaces the code",
            shown,
            where,
        )
        return shown

    async def check_first_run_code(self, raw: str) -> str:
        """The code's hash if it may claim ownership now."""
        if await self.store.has_owner():
            raise FirstRunClosed("this platform already has an owner; sign in instead")
        code_hash = digest(normalize_code(raw))
        if not await self.store.first_run_matches(code_hash):
            log.warning("wrong first-run code entered")
            raise SignInFailed("that is not the current first-run code (see admin's log)")
        return code_hash

    # Discord round trip
    def _discord(self, platform: bool) -> Discord:
        discord = (self.platform.discord if self.platform else None) if platform else self.discord
        if discord is None:
            raise SignInUnavailable("Discord sign-in is not configured")
        return discord

    async def start(
        self,
        claim_hash: str | None = None,
        return_path: str | None = None,
        *,
        platform: bool = False,
    ) -> tuple[str, str]:
        """(authorize URL, flow nonce for the browser's cookie). `platform`: started on the
        superadmin hostname, which never claims ownership."""
        discord = self._discord(platform)
        now = self._now()
        state, nonce = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        verifier = secrets.token_urlsafe(64)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
        flow = Flow(
            digest(nonce),
            verifier,
            claim_hash,
            now + FLOW_LIFETIME,
            safe_return_path(return_path),
            platform,
        )
        await self.store.prune(now, now - IDLE)
        await self.store.save_flow(digest(state), flow, now)
        url = discord.authorize_url(state, challenge.rstrip(b"=").decode())
        return url, nonce

    async def cancelled(self, state: str, nonce: str | None) -> str | None:
        """Discord said no: uses up the flow and gives its return path, if this browser
        started it (the nonce cookie), so the page it came from can say so."""
        flow = await self.store.take_flow(digest(state), self._now()) if state else None
        if flow is None or not nonce or not hmac.compare_digest(flow.nonce_hash, digest(nonce)):
            return None
        return flow.return_path

    async def finish(
        self,
        state: str,
        nonce: str | None,
        code: str,
        old_session: str | None,
        *,
        platform: bool = False,
    ) -> tuple[str, User, str | None]:
        """Check the flow, ask Discord who signed in, start a session: (session id, user, the
        flow's return path). `platform`: the callback came to the superadmin hostname."""
        discord = self._discord(platform)
        now = self._now()
        flow = await self.store.take_flow(digest(state), now)
        # The nonce cookie ties the state to the browser that started the flow (login CSRF); a
        # flow finishes only on the hostname it started on, so no session changes its binding.
        if (
            flow is None
            or flow.platform != platform
            or not nonce
            or not hmac.compare_digest(flow.nonce_hash, digest(nonce))
        ):
            raise SignInFailed("this sign-in link is unknown or expired; start again")
        try:
            who = await discord.user_for_code(code, flow.verifier)
        except DiscordFailed as exc:
            log.warning("discord sign-in failed: %s", exc)
            raise KitError(
                "Discord did not confirm the sign-in", status=502, code="discord_failed"
            ) from exc
        if platform and self.platform:
            user = await self._admitted(self.platform, who, now)
        elif flow.claim_hash is None:
            user = await self.store.upsert_user(who.id, who.name, now, who.handle)
        else:
            claimed = await self.store.claim_owner(
                who.id, who.name, flow.claim_hash, now, who.handle
            )
            if claimed is None:
                raise FirstRunClosed("the first-run code was used or replaced meanwhile")
            user = claimed
            log.warning("first-run code used: user %s is the owner", user.id)
        if old_session:
            await self._end(old_session)
        session_id = secrets.token_urlsafe(32)
        await self.store.create_session(
            digest(session_id),
            user.id,
            now,
            now + ABSOLUTE,
            platform=platform,
            mfa_enabled=who.mfa_enabled,
        )
        log.info("signed in: user %s%s", user.id, " on the platform" if platform else "")
        return session_id, user, flow.return_path

    async def _admitted(self, platform: Platform, who: DiscordUser, now: datetime) -> User:
        """The superadmin hostname: the tenants module's word comes before admin writes anything,
        so a refused person (anyone on the tailnet may try) leaves no user here and someone the
        owner removed stays removed (#1589). It is asked under the id the account has here, or
        the one a new row will get."""
        known = await self.store.user_by_discord(who.id)
        asked = known.id if known else new_user_id()
        await platform.admit(asked, who.id, who.name, who.mfa_enabled)
        user = await self.store.upsert_user(who.id, who.name, now, who.handle, new_id=asked)
        if user.id != asked:
            # A sign-in elsewhere made the account's row meanwhile: tenants learns that id, else
            # every lookup of this session would find no superadmin and end it.
            await platform.admit(user.id, who.id, who.name, who.mfa_enabled)
        return user

    # sessions
    async def session(self, session_id: str | None, *, platform: bool | None = None) -> Session:
        """`platform`: True takes only a session made on the superadmin hostname, False only one
        made elsewhere, None either (admin's internal address, where every module's kit asks)."""
        if not session_id:
            raise NotSignedIn("sign in first")
        id_hash = digest(session_id)
        row = await self.store.get_session(id_hash)
        now = self._now()
        if row is None or (platform is not None and row.platform != platform):
            raise NotSignedIn("sign in first")
        if now >= row.expires_at or now >= row.last_seen_at + IDLE:
            await self._end(session_id)
            raise NotSignedIn("the session expired; sign in again")
        if row.platform and not (
            self.platform and await self.platform.still_superadmin(row.user.id, row.mfa_enabled)
        ):
            await self._end(session_id)
            raise NotSignedIn("no longer a superadmin; sign in again")
        last_seen = row.last_seen_at
        if now - last_seen >= TOUCH_AFTER:
            await self.store.touch_session(id_hash, now)
            last_seen = now
        expires = min(row.expires_at, last_seen + IDLE)
        look = await self.looks.get(row.user.id)
        if row.platform:
            # Bound to the platform: no event's rights, and the superadmin's word for every kit.
            return Session(
                row.user.id, row.user.name, frozenset(), expires, superadmin=True, look=look
            )
        rights = ROLE_RIGHTS.get(row.role or "", frozenset())
        if self.dev is not None:
            rights |= await self.dev.rights(row.user.id)
        return Session(row.user.id, row.user.name, rights, expires, look=look)

    async def session_body(
        self, session_id: str | None, *, platform: bool | None = None
    ) -> dict[str, object]:
        """GET /api/admin/session (contracts/admin.md)."""
        s = await self.session(session_id, platform=platform)
        return {
            "user": {"id": s.user_id, "name": s.user_name},
            "rights": sorted(s.rights),
            "expires_at": _iso(s.expires_at),
            "superadmin": s.superadmin,
            "look": s.look,
        }

    async def sign_out(self, session_id: str | None) -> None:
        """Ends the session if there is one: signed out is the outcome either way."""
        if session_id:
            await self._end(session_id)

    async def _end(self, session_id: str) -> None:
        await self.store.delete_session(digest(session_id))
        self._on_session_end(session_id)

    # roles
    async def users(self) -> list[tuple[User, str | None]]:
        return await self.store.list_users()

    async def people(self) -> list[Person]:
        return await self.store.people()

    async def user(self, user_id: str) -> User | None:
        """Anyone who ever signed in, removed people too, like `users`."""
        found = await self.store.get_role(user_id)
        return None if found is None else found[0]

    async def remove(self, user_id: str, actor: str) -> Event:
        """Signs them out at once and takes their role; the owner stays. Emits
        admin.rights.changed with no rights, which also drops every module's cached answer."""
        found = await self.store.get_role(user_id)
        if found is None:
            raise UnknownUser("no such user")
        if found[1] == "owner":
            raise BadRole("the owner cannot be removed")
        await self.store.remove_user(user_id, self._now())
        log.info("user %s removed by %s", user_id, actor)
        return await self._rights_changed(user_id, None, actor)

    async def forget(self, user_id: str) -> Event:
        """A deleted user (tenants.user.deleted, #1529): their account, role and sessions go.
        Emits admin.rights.changed with no rights, which drops every module's cached answer; each
        admin container handling the event emits it, which is harmless."""
        await self.store.forget_user(user_id)
        log.info("user %s deleted", user_id)
        return await self._rights_changed(user_id, None, DELETED_BY)

    async def set_role(self, user_id: str, role: str | None, actor: str) -> Event:
        """Grant `admin` or remove it; the owner's role is fixed. Emits admin.rights.changed."""
        if role not in ("admin", None):
            raise BadRole("role must be admin or none")
        found = await self.store.get_role(user_id)
        if found is None:
            raise UnknownUser("no such user")
        if found[1] == "owner":
            raise BadRole("the owner's role cannot be changed")
        if not await self.store.set_role(user_id, role, actor, self._now()):
            raise UnknownUser("no such user")  # removed: People no longer lists them
        return await self._rights_changed(user_id, role, actor)

    async def _rights_changed(self, user_id: str, role: str | None, actor: str) -> Event:
        return await self.bus.publish(
            "admin.rights.changed",
            {
                "user_id": user_id,
                "rights": sorted(ROLE_RIGHTS.get(role or "", frozenset())),
                "actor_user_id": actor,
            },
            version=1,
            # Roles are platform-wide until the central sign-in binds sessions to a tenant (#52).
            platform=True,
        )
