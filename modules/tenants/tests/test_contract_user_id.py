"""The contract's `UserId` (contracts/tenants.openapi.yaml) takes every id the module takes
(`users.USER_ID`, #1657): admin hands out `u_` and a UUID, which the first event admins of a new
event (`admin_user_ids`) and the users' reads carry, and the old ids stay valid."""

from __future__ import annotations

import re
import uuid
from pathlib import Path

import yaml

from lanstage_tenants.users import USER_ID

CONTRACT = Path(__file__).resolve().parents[3] / "contracts" / "tenants.openapi.yaml"


def pattern() -> re.Pattern[str]:
    spec = yaml.safe_load(CONTRACT.read_text(encoding="utf-8"))
    return re.compile(spec["components"]["schemas"]["UserId"]["pattern"])


def test_the_contract_takes_admins_uuid_ids_and_the_old_ones() -> None:
    for user_id in (f"u_{uuid.uuid4()}", "u_123", "u_demo", "u_" + "a" * 40):
        assert USER_ID.fullmatch(user_id), user_id
        assert pattern().search(user_id), user_id


def test_the_contract_refuses_what_the_module_refuses() -> None:
    for user_id in ("123", "u_", "u_a b", "u_a/b", "u_" + "a" * 65, "x_abc"):
        assert USER_ID.fullmatch(user_id) is None, user_id
        assert pattern().search(user_id) is None, user_id
