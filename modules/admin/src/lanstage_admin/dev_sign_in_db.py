"""Persistence for the dev sign-in (#1035, dev_sign_in.py), in Postgres and as a memory twin for
the tests (tests/test_dev_sign_in_store.py runs both). Its rows: dev users in admin_users,
sessions marked with their run in admin_sessions, and the Test crew's grant
(migrations/009_dev_sessions.sql).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Protocol

import asyncpg

from .auth_db import User
from .auth_memory import MemoryAuthStore

# A Discord id is a number, so no Discord sign-in can ever reach a dev user's row.
DEV_DISCORD_PREFIX = "dev:"


def sim_pattern(run: str) -> str:
    """The LIKE pattern of a run's simulated users; `run` is checked to be [a-z0-9] first, so it
    holds no wildcard."""
    return f"sim-{run}-%"


class DevStore(Protocol):
    async def ensure_user(self, user_id: str, name: str, now: datetime) -> User:
        """Makes the dev user, or brings it back as a member if the owner removed it."""

    async def existing(self, user_id: str) -> User | None:
        """A user who signed in and was not removed."""

    async def create_session(
        self, id_hash: str, user_id: str, run: str, now: datetime, expires_at: datetime
    ) -> None: ...

    async def grant(self, user_id: str, run: str, rights: frozenset[str], now: datetime) -> None:
        """Replaces the user's grant: one Test crew, holding what its last sign-in asked for."""

    async def rights(self, user_id: str) -> frozenset[str]: ...

    async def revoke(self, run: str) -> list[str]:
        """Ends the run's sessions, drops its grants and deletes its simulated users; answers
        every user id that lost a session or a right."""


class PgDevStore:
    def __init__(self, pool: asyncpg.Pool) -> None:
        self._pool = pool

    async def ensure_user(self, user_id: str, name: str, now: datetime) -> User:
        row = await self._pool.fetchrow(
            "INSERT INTO admin_users (id, discord_id, name, created_at, last_seen_at)"
            " VALUES ($1, $2, $3, $4, $4) ON CONFLICT (id) DO UPDATE"
            " SET removed_at = NULL, last_seen_at = EXCLUDED.last_seen_at"
            " RETURNING id, discord_id, name, handle",
            user_id,
            DEV_DISCORD_PREFIX + user_id,
            name,
            now,
        )
        assert row is not None
        return User(str(row["id"]), str(row["discord_id"]), str(row["name"]), row["handle"])

    async def existing(self, user_id: str) -> User | None:
        row = await self._pool.fetchrow(
            "SELECT id, discord_id, name, handle FROM admin_users"
            " WHERE id = $1 AND removed_at IS NULL",
            user_id,
        )
        if row is None:
            return None
        return User(str(row["id"]), str(row["discord_id"]), str(row["name"]), row["handle"])

    async def create_session(
        self, id_hash: str, user_id: str, run: str, now: datetime, expires_at: datetime
    ) -> None:
        await self._pool.execute(
            "INSERT INTO admin_sessions (id_hash, user_id, created_at, last_seen_at, expires_at,"
            " dev_run) VALUES ($1, $2, $3, $3, $4, $5)",
            id_hash,
            user_id,
            now,
            expires_at,
            run,
        )

    async def grant(self, user_id: str, run: str, rights: frozenset[str], now: datetime) -> None:
        await self._pool.execute(
            "INSERT INTO admin_dev_grants (user_id, run_id, rights, granted_at)"
            " VALUES ($1, $2, $3, $4) ON CONFLICT (user_id) DO UPDATE SET run_id = EXCLUDED.run_id,"
            " rights = EXCLUDED.rights, granted_at = EXCLUDED.granted_at",
            user_id,
            run,
            sorted(rights),
            now,
        )

    async def rights(self, user_id: str) -> frozenset[str]:
        found = await self._pool.fetchval(
            "SELECT rights FROM admin_dev_grants WHERE user_id = $1", user_id
        )
        return frozenset(found or ())

    async def revoke(self, run: str) -> list[str]:
        async with self._pool.acquire() as conn, conn.transaction():
            sessions = await conn.fetch(
                "DELETE FROM admin_sessions WHERE dev_run = $1 RETURNING user_id", run
            )
            grants = await conn.fetch(
                "DELETE FROM admin_dev_grants WHERE run_id = $1 RETURNING user_id", run
            )
            users = await conn.fetch(
                "DELETE FROM admin_users WHERE id LIKE $1 RETURNING id", sim_pattern(run)
            )
        ended = {r["user_id"] for r in [*sessions, *grants]} | {r["id"] for r in users}
        return sorted(str(user_id) for user_id in ended)


@dataclass
class MemoryDevStore:
    auth: MemoryAuthStore
    runs: dict[str, str] = field(default_factory=dict)
    """Session id hash -> its run."""
    grants: dict[str, tuple[str, frozenset[str]]] = field(default_factory=dict)

    async def ensure_user(self, user_id: str, name: str, now: datetime) -> User:
        user = self.auth.users.setdefault(
            user_id, User(user_id, DEV_DISCORD_PREFIX + user_id, name)
        )
        self.auth.removed.discard(user_id)
        self.auth.seen[user_id] = now
        return user

    async def existing(self, user_id: str) -> User | None:
        return None if user_id in self.auth.removed else self.auth.users.get(user_id)

    async def create_session(
        self, id_hash: str, user_id: str, run: str, now: datetime, expires_at: datetime
    ) -> None:
        await self.auth.create_session(id_hash, user_id, now, expires_at)
        self.runs[id_hash] = run

    async def grant(self, user_id: str, run: str, rights: frozenset[str], now: datetime) -> None:
        self.grants[user_id] = (run, rights)

    async def rights(self, user_id: str) -> frozenset[str]:
        return self.grants.get(user_id, ("", frozenset()))[1]

    async def revoke(self, run: str) -> list[str]:
        ended: set[str] = set()
        for id_hash in [h for h, r in self.runs.items() if r == run]:
            del self.runs[id_hash]
            found = self.auth.sessions.pop(id_hash, None)
            if found is not None:
                ended.add(found[0])
        for user_id in [u for u, (r, _) in self.grants.items() if r == run]:
            del self.grants[user_id]
            ended.add(user_id)
        prefix = sim_pattern(run).removesuffix("%")
        for user_id in [u for u in self.auth.users if u.startswith(prefix)]:
            del self.auth.users[user_id]
            self.auth.roles.pop(user_id, None)
            self.auth.sessions = {k: v for k, v in self.auth.sessions.items() if v[0] != user_id}
            ended.add(user_id)
        return sorted(ended)
