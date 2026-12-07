# Plan: issue #974 — the rights routes the contract names, and preset tests both ways

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, task by task, test first. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `GET` and `PUT /api/admin/rights/{user_id}` as [contracts/admin.md](../../contracts/admin.md#granting-rights) (Granting rights) describes, and the presets tests of `modules/admin/tests/test_rights_presets.py` made strict both ways.

**Architecture:** Grants are stored per event in admin's Postgres (one new table, bound by RLS like the settings), behind a small store with a memory twin for the tests. A new `rights_routes.py` serves both paths under the request's tenant. A `members.py` seam answers "is this user a member of this event, and an event admin?", so the routes do not change when the tenants module answers that (#150). The presets tests read the contracts in two directions and fail loudly on a preset they cannot parse.

**Tech stack:** Python 3, Starlette, asyncpg, pytest; `canccu_kit` (tenancy, bus, service identity).

**Status:** waiting for the product owner on Q1–Q3 ([Questions](#questions)). No code before `plan-ok`.

**Spec:** [issue #974](https://github.com/Tammilanit/canccuplatform-next/issues/974); [contracts/admin.md](../../contracts/admin.md#granting-rights) (Granting rights); `getUserRights` / `putUserRights` and the `UserRights` / `UserRightsUpdate` schemas in [contracts/admin.openapi.yaml](../../contracts/admin.openapi.yaml); `GET /internal/tenants/tenants/{tenant_id}/users/{user_id}` and the role-only rights in [contracts/tenants.md](../../contracts/tenants.md#users-roles-and-membership).

## Why a plan first
The issue says the routes "implement the existing contract", but the contract builds on two parts of the platform that do not exist yet:

1. **Membership (#150, open, `blocked`).** The contract answers 404 `not_found` for "a user who is not a member of the event" and returns `event_admin`. Both come from the tenants module's `GET /internal/tenants/tenants/{tenant_id}/users/{user_id}`, which is not served yet. Every module that needs membership waits on a seam today (`everySessionIsMember` in pizza and tournament, `access.py` in agenda and notify).
2. **Sessions bound to an event (#52, open).** "A session's `rights` are those of the user's role in the event plus the rights granted to the user" needs `GET /api/admin/session` to know the event. Today the kit asks it on admin's internal host, which is no tenant's hostname (`tenancy.py`). Roles are platform-wide (`owner`, `admin`), and `Auth.session` adds role rights only. So a grant stored per event cannot reach a session yet without a change to the kit's session read (in both kits) and to the admin contract.

So the routes can be built to the letter, but a grant only takes effect once one of those lands. Which way to go is a product decision (Q1). It is also rights code, which [AGENTS.md](../../AGENTS.md#merge-rules) puts in the high risk class, whatever the issue's "normal" says (Q3).

## Questions
**Q1. What should a grant do before #52?**
- **A. Store and serve now, take effect with #52 (recommended).** Both routes, the store, the audit, the event and the drop on `tenants.member.left` are built now, to the contract. `GET /api/admin/session` keeps answering the role's rights until #52 binds sessions to an event; #52 then adds the event's grants in one place (`Auth.session`). The Roadmap note below hands that to #52. About 800 changed lines, only in `modules/admin`.
  Why recommended: it meets the issue's criteria. It keeps rights code out of both kits, and #52 has to redesign the session read anyway; building a stopgap first means doing that work twice and adding risk. The cost is that Studio (not built, out of scope here) cannot use a grant before #52.
- **B. Also make grants count now.** As A, plus the kit sends the request's tenant with its session read (an additive, optional parameter on `GET /api/admin/session`), and admin adds that tenant's grants. That means a contract change, changes to `packages/kit-py` and `packages/kit-ts` (every module's rights check goes through them), and tests in both kits. About +700 lines, and a stopgap #52 replaces.
- **C. Wait.** Mark #974 `blocked` on #150 and #52 and build nothing now. The three test criteria wait with it, unless the lead moves them to an issue of their own.

**Q2. A deleted user's grants.** admin.md says a member's list is emptied, never deleted, on `tenants.member.left` and `tenants.user.deleted`, so `rights_version` keeps counting across a rejoin. tenants.md (Deleting a user) says every module deletes that user's rows in every tenant. Recommended: on `tenants.user.deleted`, delete the user's rows in every tenant (a deleted user never rejoins, so the version has nothing to protect) and emit `admin.rights.changed` with an empty list per tenant that had a non-empty list; on `tenants.member.left`, empty the list as admin.md says. The PR then names the wording in admin.md that needs fixing as a `Roadmap note:`. The alternative is to empty the list, which keeps a user id after deletion.

**Q3. Risk class.** The issue says normal. The PUT route hands out rights, and AGENTS.md (Merge rules) names "code or config for … rights" as high. Proposed: **high** for the package, so a maintainer accepts it. Confirm or say normal.

## Decisions this plan makes (the reviewer checks them)
- **Membership before #150:** `members.py` defines `Members = Callable[[str, str], Awaitable[Membership | None]]`, called with `(tenant_id, user_id)`. `Membership` is a frozen dataclass with `member: bool` and `event_admin: bool`. Until #150 the seam is admin's own users: a user admin knows (`AuthStore.get_role`) and has not removed counts as a member, and `event_admin` is `role in ("owner", "admin")`, the platform-wide roles that hold every right today. #150 replaces only this function with a call to `GET /internal/tenants/tenants/{tenant_id}/users/{user_id}`. A comment there names #150, as pizza's seam does.
- **User ids:** the path's `user_id` is accepted as `u_[A-Za-z0-9-]{1,64}`, not the contract's `^u_[A-Za-z0-9]{1,40}$`. Admin's real ids are `u_<UUID>` with hyphens (#879, PR #881); the stricter pattern would refuse every real user. Anything else is 404 `not_found`, so the answer does not say which ids exist. One test uses a UUID-shaped id.
- **The role-only rights** (`tenants.admins.write`, `tenants.lifecycle.write`, `tenants.access.write`) and `admin.rights.write` itself: the first three are 400 `right_role_only`. `admin.rights.write` may be granted, as the contract says ("a granted `admin.rights.write` never passes on more than its holder has"); the caller-holds-every-changed-right rule bounds it.
- **Unknown rights need no check of their own:** a well-formed right that no role holds is held by no caller either, so the caller-holds-every-changed-right rule already refuses it (403 `missing_right`). No extra code; one test pins it.
- **Audit:** through the tenants module's `POST /internal/tenants/audit` with admin's service identity, action `admin.rights.changed`, `changes` = `{"rights": {"old": [...], "new": [...]}}`, in the same request. A small `audit.py` client, shaped like notify's `TenantsAudit`. A failed audit write fails the request (502 `audit_failed`) and nothing is stored. Order: check, audit, store, emit.
  - The stale-version race (two writes read the same version) is caught by the store's compare-and-set; the loser gets 409 even if its audit entry went in. That leaves an audit line for a change that did not happen. Accepted: the entry says what was asked; the alternative (store first, then audit) can leave a change with no audit line, which is worse.
- **Event:** `admin.rights.changed` on the tenant's stream (`t:<tenant>:events:admin`, [events.md](../../contracts/events.md#tenant-in-the-envelope)), with `user_id`, `rights` (the full new granted list, sorted) and `actor_user_id`. Today's role changes stay on the platform stream.
- **Archived:** the request's `TenantContext["status"] == "archived"` is 409 `event_archived` on PUT; GET works in every status.
- **The drop on leaving:** admin's existing tenants subscription (`main.py`, `drop_cached_tenants`) also feeds `tenants.member.left` and `tenants.user.deleted` to `RightsGrants.drop(tenant, user_id)`. The list is emptied and `rights_version` + 1; the event is emitted only when the list was not already empty. `tenants.admin.removed` is ignored, by design (contract).
- **Paths:** `/api/admin/rights` joins `TENANT_PATHS`. `Route("/api/admin/rights/presets", …)` stays registered before `Route("/api/admin/rights/{user_id}", …)`; a test asserts that `GET …/presets` still answers the presets and not a 404 for user `presets`.

## Global constraints
- No contract change (Q1 A): the routes, codes and fields are the contract's as written. If an implementation step finds the contract wrong, stop and write a `Roadmap note:`.
- One migration, additive: `009_rights_grants.sql`, a new table only.
- No real event, venue, person or Discord id in tests or fixtures; names as in the existing tests (`Olli`, `Aino`).
- About 400 lines per source file: `app.py` (289) only gains two `Route` lines; the routes go in `rights_routes.py`, the store in `rights_db.py`.
- Comments say why, not what (AGENTS.md, the comment rule).
- PR body: `Closes #974`, `Risk:` as answered in Q3, `Tier: plan` → the execution PR says `Tier: feature`.

## Review Focus
1. A caller with `admin.rights.write` from a grant (not the owner) adds a right they do not hold → 403 `missing_right`; removing a right they do not hold → 403 as well. Tested in Task 3.
2. `PUT` with `rights` that repeat an item, or more than 200 → 400 `invalid_request` (`uniqueItems`, `maxItems`). Tested in Task 3.
3. `rights_version` as a bool (`true`) or a negative number → 400, not a version match. Tested in Task 3.
4. A user removed from People after a grant → the next `GET` is 404, and the stored list stays (it is the membership seam that says no, not a delete). Tested in Task 3.
5. `GET /api/admin/rights/presets` keeps working once `{user_id}` exists. Tested in Task 3.

## Files
- Create: `modules/admin/migrations/009_rights_grants.sql`; `modules/admin/src/canccu_admin/rights_db.py` (the `RightsGrants` protocol, its Postgres and memory stores); `modules/admin/src/canccu_admin/members.py` (the membership seam); `modules/admin/src/canccu_admin/audit.py` (the tenants audit client); `modules/admin/src/canccu_admin/rights_routes.py` (both routes and the drop on leaving).
- Modify: `modules/admin/src/canccu_admin/app.py` (the routes, in order), `tenancy.py` (`TENANT_PATHS`), `main.py` (wire the store, the seam, the audit client; the tenants events), `modules/admin/tests/conftest.py` (the memory store and a fake audit in `World`).
- Test: `modules/admin/tests/test_rights_presets.py` (Task 1), `modules/admin/tests/test_rights_grants.py` (Tasks 2–4), `modules/admin/tests/test_store_pg.py` (Task 2, the Postgres store and RLS).

---

### Task 1: The presets tests, both ways and strict

**Files:** Modify `modules/admin/tests/test_rights_presets.py` only.

- [ ] **Step 1: The 403 also for the `admin` role.** In `test_the_presets_need_the_right_to_grant`, after the member's 403, make the member `admin` the way `test_rights.py::test_owner_makes_a_member_admin` does (`POST /admin/people/{id}` with `role=admin`), then assert `GET PATH` as that member is 403 with code `missing_right` and `"screen_crew" not in r.text`. Run `pytest tests/test_rights_presets.py`: passes (the route already needs `admin.rights.write`). Check that the test is real: change `rights_presets` in `app.py` to need `admin.settings.read`, run it, and confirm it fails; then undo.
- [ ] **Step 2: Both directions.** Rename `test_each_preset_holds_the_rights_its_contract_names` to `test_each_preset_holds_exactly_the_rights_its_contract_names`. For each preset, the rights the contract text lists, `set(re.findall(r"`([a-z]+\.[a-z0-9_.]+)`", definition))`, equal `set(preset.rights)`. Run it and confirm it fails when one right is dropped from `PRESETS`, and when one is added to a scratch copy of the contract text (the test takes the text through `defined_presets(texts)`, see Step 3).
- [ ] **Step 3: Find presets robustly.** Change `defined_presets` to `defined_presets(texts: dict[str, str] | None = None) -> dict[str, str]` (module → contract text; default reads `contracts/*.md`), answering preset id → its definition text:
  - A bullet `- \`<module>_<name>\`: …` defines a preset; its definition is the bullet with its indented continuation lines.
  - Any other mention of `` `<module>_<name>` `` in a module's own contract, within the same paragraph (lines up to a blank line or a heading) as the word "preset", defines it too, with that paragraph as its definition. A mention in another module's contract (matches.md names the tournament's) is not a definition.
  - A token `` `<module>_<name>` `` in a module's own contract that is neither, and that is not a known non-preset name, fails loudly: `pytest.fail(f"{module}.md: cannot tell whether {name} is a preset")`. The known non-presets are a short list in the test, each with the reason (for example `show_preset` is a field, not a preset). If the list is long, use a narrower rule instead and say so in the PR.
  - New test `test_a_preset_split_over_lines_is_still_found`: `defined_presets({"demo": "Presets:\n\n- `demo_crew`:\n  `demo.a.read`,\n  `demo.b.write`\n"})` → `{"demo_crew": …}` with both rights in its definition; and a paragraph form `"The\npreset `demo_lead`\nholds `demo.a.read`."` → found.
  - New test `test_an_unparsed_preset_mention_fails_loudly`: `defined_presets({"demo": "Use `demo_thing` here."})` raises `pytest.fail.Exception`.
  Run `pytest tests/test_rights_presets.py`: all pass on today's contracts.
- [ ] **Step 4: Commit** `test(admin): rights presets checked both ways, for the admin role, and parsed strictly`.

### Task 2: The grants store and its table

**Interfaces — Produces:**
- `rights_db.Grants`: frozen dataclass `rights: tuple[str, ...]` (sorted), `version: int`.
- `rights_db.RightsGrants` protocol, every call inside the request's `tenant_scope`:
  - `async def read(self, user_id: str) -> Grants` — `Grants((), 0)` for a user never granted anything.
  - `async def replace(self, user_id: str, rights: Sequence[str], expected_version: int) -> Grants | None` — `None` when the stored version is not `expected_version` (stale); otherwise stores the sorted list with version + 1.
  - `async def drop(self, user_id: str) -> Grants | None` — empties the list, version + 1; `None` when the user had no row.
- `rights_db.PgRightsGrants(db)` and `rights_db.MemoryRightsGrants()`.

- [ ] **Step 1: Failing tests** in `tests/test_rights_grants.py` (memory store) and `tests/test_store_pg.py` (Postgres, the module's existing `_test` database fixtures): `test_a_new_user_has_no_grants_and_version_0`; `test_replace_sorts_and_counts_versions` (replace with `["b.x", "a.y"]` at 0 → `("a.y", "b.x")`, 1; again at 1 → 2); `test_a_stale_version_is_refused` (replace at 0 after version 1 → `None`, the stored list unchanged); `test_drop_empties_and_keeps_counting` (after drop the version is 2 and a replace at 1 is stale); in the Pg file, `test_grants_are_per_tenant` (a grant in tenant A is not read in tenant B, by RLS).
- [ ] **Step 2: Run them; they fail** (`ModuleNotFoundError: canccu_admin.rights_db`).
- [ ] **Step 3: The migration** `009_rights_grants.sql`: table `admin_tenant_rights_grants (tenant_id text NOT NULL DEFAULT NULLIF(current_setting('canccu.tenant', true), ''), user_id text NOT NULL, rights text[] NOT NULL DEFAULT '{}', rights_version integer NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (tenant_id, user_id))`; RLS enabled and forced with the `canccu_tenant` policy as in `005_settings_changes.sql`; `GRANT SELECT, INSERT, UPDATE ON … TO canccu_admin_app` (no DELETE: the list is emptied, never deleted).
- [ ] **Step 4: The stores.** `replace` is one statement: `INSERT … ON CONFLICT (tenant_id, user_id) DO UPDATE … WHERE admin_tenant_rights_grants.rights_version = $expected RETURNING …`, with the insert branch taken only when `$expected = 0`; no row back means stale.
- [ ] **Step 5: Run the tests; they pass.** Run the migration lint the module's README names.
- [ ] **Step 6: Commit** `feat(admin): a store for the rights granted one by one, per event`.

### Task 3: `GET` and `PUT /api/admin/rights/{user_id}`

**Interfaces — Consumes:** Task 2's `RightsGrants`, `Grants`. **Produces:** `members.Membership`, `members.Members`, `members.admin_users(store: AuthStore) -> Members`; `audit.TenantsAudit` with `async def append(self, tenant_id: str, action: str, actor_user_id: str, target: dict[str, str], changes: dict[str, object]) -> None`; `rights_routes.rights_routes(grants: RightsGrants, members: Members, audit: TenantsAudit, bus: Bus, need: Need) -> list[Route]` (the `{user_id}` routes only; `app.py` lists them after the presets route).

- [ ] **Step 1: Failing tests** in `tests/test_rights_grants.py`, with `World` given the memory store and a fake audit that records its calls (`world.audits`):
  - `test_the_owner_reads_a_members_grants`: `GET` for Aino → 200, `{"user_id": aino, "rights": [], "rights_version": 0, "event_admin": False}`, valid against `UserRights`.
  - `test_the_owner_grants_a_preset_and_takes_one_right_back`: `PUT` with `screen_crew`'s rights and version 0 → 200, sorted, version 1; then `PUT` without `screen.ticker.write` at version 1 → version 2. Audit called twice with action `admin.rights.changed` and old/new lists; two `admin.rights.changed` events on the tenant stream with the full new lists and `actor_user_id`.
  - `test_granting_needs_the_right_to_grant`: no session → 401 on both; the member with no role → 403 `missing_right`; the `admin` role → 403 `missing_right` on both.
  - `test_a_granted_rights_write_passes_on_no_more_than_its_holder_has`: give a second member `admin.rights.write` and `screen.devices.read` through the store; they grant `screen.devices.read` → 200; they grant `moments.read` → 403 `missing_right`; they take away a right they do not hold from someone who has it → 403. (Until #52 a session does not carry grants (Q1 A), so this test gives that member's session the two rights through the `World`'s `authorize`.) Also: a right no role holds (`demo.made.up`) → 403 `missing_right`, even for the owner.
  - `test_a_role_only_right_cannot_be_granted`: each of the three → 400 `right_role_only`.
  - `test_bad_bodies_are_refused`: not `<module>.<right>`, a repeated right, 201 rights, `rights_version: true`, `-1`, a missing field, an extra field → 400 `invalid_request`; nothing stored, nothing audited.
  - `test_a_stale_version_is_409`; `test_an_archived_event_is_409_on_put_only`; `test_a_non_member_is_404` (an unknown id, a UUID-shaped unknown id, a removed member, `u_bad!`).
  - `test_the_presets_path_is_not_a_user`: `GET /api/admin/rights/presets` → the presets body.
- [ ] **Step 2: Run them; they fail** (404 on the new paths).
- [ ] **Step 3: `members.py`** with the seam described under Decisions; **`audit.py`** following `modules/notify/src/canccu_notify/main.py`'s `TenantsAudit` (service identity headers, 5 s timeout, a non-2xx raises `KitError(status=502, code="audit_failed")`).
- [ ] **Step 4: `rights_routes.py`.** Order in `PUT`: need `admin.rights.write` → membership (404) → archived (409) → body shape (400) → role-only (400) → the caller holds every right in `old △ new` (403 `missing_right`, `canccu_kit.MissingRight`) → stale check by `read` (409 `version_conflict`) → audit → `replace` (`None` → 409) → publish on the tenant stream → 200 with `UserRights`.
- [ ] **Step 5: Wire it:** `/api/admin/rights` in `TENANT_PATHS`; `*rights_routes(...)` after the presets `Route` in `app.py`; `create_app` takes `grants`, `members` and `audit` as keyword arguments; `main.py` builds `PgRightsGrants`, `admin_users(auth_store)` and `TenantsAudit(tenants_url(), identity)`.
- [ ] **Step 6: Run** `pytest tests/test_rights_grants.py tests/test_rights_presets.py tests/test_rights.py`; all pass.
- [ ] **Step 7: Commit** `feat(admin): grant rights one by one: GET and PUT /api/admin/rights/{user_id}`.

### Task 4: Grants end with the membership

**Interfaces — Consumes:** `RightsGrants.drop`. **Produces:** `rights_routes.on_tenants_event(grants: RightsGrants, bus: Bus) -> Callable[[Event], Awaitable[None]]`.

- [ ] **Step 1: Failing tests** in `tests/test_rights_grants.py`: `test_leaving_drops_the_grants` (`tenants.member.left` for Aino with a grant → `GET` shows `[]` and version 2 once she is a member again; one `admin.rights.changed` with `rights: []` and the tenants event's actor, or `null` when it has none); `test_a_deleted_user_loses_the_grants` (`tenants.user.deleted` on the platform stream, with grants in two tenants → gone in both, one event each); `test_losing_the_admin_role_keeps_the_grants` (`tenants.admin.removed` → unchanged, no event); `test_leaving_without_grants_emits_nothing`.
- [ ] **Step 2: Run them; they fail.**
- [ ] **Step 3: Implement** `on_tenants_event`, running `drop` in the event's `tenant` scope; `main.py` calls it from the existing tenants subscription beside `drop_cached_tenants`. `tenants.user.deleted` comes on the platform stream (no `tenant`) and acts in every tenant, as Q2 answers: the store gets `delete_everywhere(user_id) -> list[str]` (the tenants whose list was not empty) and one event goes out per such tenant. It finds the tenants as bot's `lifecycle.user_deleted` and moments' consumer do: a platform table without RLS, `admin_rights_grant_tenants (tenant_id text PRIMARY KEY)`, gets a row on a tenant's first grant (it holds no personal data); the store lists it, then deletes in each tenant's scope. Both the table and `DELETE` on the grants table go in the migration (Task 2, Step 3) if Q2 says delete.
- [ ] **Step 4: Run them; they pass.** **Commit** `feat(admin): rights granted in an event end with the membership`.

### Task 5: Checks and the PR
- [ ] `scripts/check-module admin`, `scripts/check-naming`, `scripts/check-tenancy`, `scripts/check-file-size`: all pass.
- [ ] Open the PR: `Closes #974`, the plan linked, `Risk:` as Q3 answered, `Tier: feature`, and these lines:
  - `Roadmap note: #52 adds the request's event's grants (RightsGrants.read) to Auth.session when it binds sessions to an event, and the kit drops its cached answer on admin.rights.changed from tenant streams too (RightsChecker.handle_event is fed from events:admin only today).`
  - `Roadmap note: #150 replaces members.admin_users with GET /internal/tenants/tenants/{tenant_id}/users/{user_id}.`

## Size
| Part | Lines (source + tests, estimated) |
|---|---|
| Task 1, presets tests | 120 |
| Task 2, store and migration | 200 |
| Task 3, routes, seam, audit, wiring | 380 |
| Task 4, the drop on leaving | 120 |
| **Total** | **≈ 820**, one package, `modules/admin` only |
