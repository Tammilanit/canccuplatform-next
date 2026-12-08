# Plan: issue #949 — per-event storage

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, task by task, test first. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** D25 for every module's files (D31 note): an event keeps its files on the platform volume within its quota (the default) or in its own S3-compatible bucket; when the bucket is unreachable the item stays on the platform and is retried, so nothing is lost.

**Architecture:** the platform volume is always the first stop. A module writes a file exactly as it does today: reserve, write, rename. Then it *offers* the file to tenants. tenants alone holds the event's bucket setting and its sealed secret. Its mover runs in the 30 s timers loop, uploads each offered file to the bucket and checks the copy. Only then does it delete the local file and release its bytes from the quota. A failed upload leaves the file where it was and retries with backoff, for ever. To read a file that has moved, a module asks tenants for a short-lived presigned URL and streams the object through its own handler, so browsers and screens never see the bucket. Deletes go through tenants too, and a remote delete is retried until it succeeds (personal data: pizza receipts).

**Tech stack:** tenants (Python, Starlette, asyncpg, httpx; SigV4 in-module, no new dependency, see Q5); kit-ts (`eventFiles`); the TypeScript modules screen, tournament and pizza; contracts `tenants.md` and its OpenAPI files.

**Status:** waiting for the product owner's answers to Q1–Q6 and `plan-ok`. Each question below has a recommendation, and the tasks are written for it. A different answer changes only the tasks the question names.

**Spec:** [issue #949](https://github.com/Tammilanit/canccuplatform-next/issues/949). Step 7 plan: [docs/briefs/step-7-tournament.md](../briefs/step-7-tournament.md) (Footage; the issue's entry under "The final issue set"). Decisions: [D25 and D31](../briefs/step-7-tournament/decisions.md). The quota rules: [contracts/tenants.md, Storage quota](../../contracts/tenants.md#storage-quota).

## Questions for the product owner

**Q1. Who sets an event's storage?**
- **A.** The superadmin only, on `PATCH /api/tenants/registry/{tenant_id}`, like `storage_quota_bytes`. The event's organiser hands the bucket details to the superadmin.
- **B.** Event admins too, with a new right `tenants.storage.write`.
- **Recommendation: A.** The setting holds a secret, and tenants then sends requests to an address someone typed in. With A, only the person who already runs the platform can point it at an address. B would also need a block on private and Docker-network addresses (SSRF), plus a settings page with screenshots. That makes the package bigger and riskier for little gain at the first events.

**Q2. Which files go to the bucket (D31: "space for other files than the tourney footage")?**
- **A.** What people upload, which is what grows:
  - screen's assets (images, videos, decks) and photo-wall photos;
  - tournament's champion photos and score screenshots (and #951's clips and photos, built on this);
  - pizza's receipt photos.
- **B.** A, plus theming's packages, screen's slide renders, admin's event profile and the venue floor plan.
- **Recommendation: A.** The B-only files are small. They are also what the event needs to look right at all: the theme CSS on every page, the renders on every screen. If they stay on the platform, an unreachable bucket can never blank a screen or unstyle the hub. Screen's player bundles are platform files and never move.

**Q3. What happens to files already in the bucket when the setting changes (another bucket, or back to the platform)?**
- **A.** The change applies to new files only. The old bucket stays readable and deletable, with its sealed credentials, until its last file is gone. Nothing moves on its own.
- **B.** The mover moves every file to the new place (bucket to bucket, or back to the volume within the quota).
- **C.** The change is refused while the old bucket still holds files.
- **Recommendation: A.** No file is ever cut off, and nothing gets copied in bulk during a weekend. B can come later if an event needs it. A `Roadmap note` records that.

**Q4. What does the quota count for an event on a bucket?**
- **A.** Only the bytes on the platform volume: files still waiting to move, plus the files that stay on the platform (Q2). A file in the bucket is released from the quota. The event's bucket has its own limits.
- **B.** Every file, wherever it is.
- **Recommendation: A.** The quota protects the shared disk, and B would defeat the point of D25. While the bucket is unreachable, the quota caps how much can pile up locally. When it is full, new uploads get the usual 413 `storage_quota_exceeded`, and no file already taken is lost.

**Q5. The S3 client.**
- **A.** A small SigV4 signer in tenants (`s3.py`, about 150 lines). It does PUT, HEAD and DELETE with header signatures, and presigned GET. It is tested against the examples AWS publishes. No new dependency.
- **B.** `aiobotocore` (botocore and its dependencies) in tenants.
- **Recommendation: A.** Four calls do not justify a large dependency tree in the container that holds every event's secrets. The signer is plain HMAC-SHA256 over documented strings, and the published examples pin it.

**Q6. Personal data in the event's bucket.** Pizza's receipt photos are personal data, and under Q2 A they would move to a bucket the event runs. Retention and privacy deletes reach the bucket (Task 4: a remote delete is retried until it succeeds).
- **A.** Allowed. The event chose its bucket and is the controller of that data.
- **B.** Receipts always stay on the platform.
- **Recommendation: A**, and the contract says so in one line: an event on a bucket keeps its attendees' receipt photos there.

## Global constraints
- The contract changes are additive only: a new field `storage` on the registry row, new internal paths, and a new `remote` part in the storage read ([0029](../decisions/0029-additive-contracts-ship-with-consumers.md)). They ship in this PR with their code.
- Migration `006_event_storage.sql` is additive: two new tables, each with `ENABLE` and `FORCE ROW LEVEL SECURITY`, policy `canccu_tenant` and `GRANT … TO canccu_tenants_app`, as in `002_storage.sql`. `scripts/check-tenancy` passes.
- The secret is sealed with kit-py `SecretBox`, with aad `tenants:storage:<tenant_id>:<target_id>`. No read, log line, audit entry, event or error message ever contains it. A read shows `secret_set: true`.
- Presigned URLs live for 300 s, stay in module memory only, and are never logged or sent to a client.
- Object key: `<prefix><module>/<path inside the module's tree>`. It mirrors `/files/<tenant>/<module>/`, so a bucket can be copied back onto the volume as it is. `tenantFile`'s path check guards every key.
- No redirect is followed on any bucket request. A response body is never logged; only an error code is stored: `unreachable`, `denied`, `no_bucket`, `integrity` or `failed`.
- `CANCCU_SECRETS_KEY` and `CANCCU_SECRETS_KEYS_RETIRED` go on the tenants container in `deploy/compose.yml`, with the same default as the other containers.
- No event, venue or host names. Tests use `bucket.example.test`, the tenant `demo` and the module names that exist.
- Lean scope: no settings page (Q1 A), no bulk move (Q3 A), no cache in front of the bucket, and no change to tenant delete, which does not exist yet (`registry.py:177`). Its comment gains the line "also delete the event's bucket objects and targets" (a Follow-up).

## Review Focus
1. **A file offered, then deleted before the mover gets to it** (screen's content-addressed files are deleted and re-uploaded under the same name). The last call wins: each row carries a `generation`, the mover's finishing UPDATE matches it, and a stale upload's object is deleted. Pinned by Task 4 `test_delete_during_upload_wins` and `test_reoffer_after_delete_uploads_again`.
2. **The bucket answers 200 but the copy is short or wrong.** The local file is deleted only when the PUT's ETag equals the MD5 the mover computed while streaming, and a HEAD shows the same size. Pinned by Task 4 `test_bad_etag_keeps_local_file`.
3. **A reader opens the file while the mover deletes it.** `open` falls back to the bucket on `ENOENT`; a stream already open keeps reading (Linux unlink semantics). Pinned by Task 5 `test_open_falls_back_when_local_vanishes`.
4. **The offer call fails because tenants is down after the write.** The file stays local and is served from there. Nothing is lost, but it never moves. Each module's existing hourly upkeep (screen, theming) or a new kit `reofferAll` (tournament, pizza) offers every local file again: offers are idempotent on the same generation. Pinned by Task 5 `test_offer_failure_is_not_an_upload_failure` and Task 6 `test_upkeep_reoffers_local_files`.
5. **Two tenants' containers race on one row** (every container runs the timers). A row is claimed with a conditional UPDATE that sets `claimed_until = now() + 15 min`, and only the claimer touches the file. Pinned by Task 4 `test_two_movers_claim_one_row_once`.

---

### Task 1: The tables and the signer (tenants)

**Files:**
- Create: `modules/tenants/migrations/006_event_storage.sql`, `modules/tenants/src/canccu_tenants/s3.py`, `modules/tenants/tests/fake_s3.py` (an in-process ASGI fake bucket mounted on an `httpx.MockTransport`; no network), `modules/tenants/tests/test_s3.py`

**Interfaces:**
- Produces, in the tables:
  - `storage_targets(id bigserial, tenant_id, endpoint text, region text, bucket text, prefix text, path_style bool, access_key_id text, secret_sealed text, created_at, retired_at timestamptz NULL)`. An event's current target is its one row with `retired_at IS NULL`; a partial unique index enforces that.
  - `storage_items(tenant_id, module, path, bytes bigint, generation bigint, target_id bigint NULL, state text CHECK (state IN ('pending','stored','deleting')), attempts int, next_try_at, claimed_until, last_error text NULL, updated_at, PRIMARY KEY (tenant_id, module, path))`, with an index on `(state, next_try_at)`.
- Produces in `s3.py`:
  - `Target(endpoint, region, bucket, prefix, path_style, access_key_id, secret)`, a frozen dataclass whose `__repr__` hides `secret`.
  - `sign_headers(target, method, key, headers, now) -> dict`
  - `presign_get(target, key, now, expires=300) -> str`
  - `async put(client, target, key, stream, size, now) -> str`, which returns the ETag
  - `async head(client, target, key, now) -> int | None`
  - `async delete(client, target, key, now) -> None`
  - `S3Error(code)`, where `code` is one of the codes in Global constraints. Transport errors map to `unreachable`, 403 to `denied`, `NoSuchBucket` to `no_bucket`, any other code to `failed`. httpx is called with `follow_redirects=False`.

- [ ] **Step 1: Write the failing tests** in `test_s3.py`:
  - `test_signature_matches_aws_example`: AWS SigV4 documentation's GET-object example (`examplebucket`, key `test.txt`, `Range: bytes=0-9`, 20130524T000000Z, `us-east-1`). The `Authorization` header equals the documented `f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41` signature.
  - `test_presign_matches_aws_example` (copy both expected values from the AWS page when writing the tests): the documented presigned-URL example's `X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404`.
  - `test_put_and_head_against_the_fake`, `test_unreachable_maps_to_code`, `test_403_maps_to_denied`, `test_redirect_is_not_followed`.
  - `test_target_repr_hides_secret`.
- [ ] **Step 2:** `pytest tests/test_s3.py` → fails (no module).
- [ ] **Step 3:** Write the migration and `s3.py`. Header auth uses `x-amz-content-sha256: UNSIGNED-PAYLOAD` for PUT (S3 and MinIO accept it), so a 200 MB clip is streamed, not hashed twice. Path style is `endpoint/bucket/key`; virtual host style is `bucket.endpoint/key`.
- [ ] **Step 4:** `pytest tests/test_s3.py` → passes. `scripts/check-tenancy` → passes.
- [ ] **Step 5:** Commit `feat(tenants): storage targets and items tables, and a SigV4 client`.

### Task 2: The setting (tenants registry)

**Files:**
- Create: `modules/tenants/src/canccu_tenants/event_storage.py` (the setting: parse, seal, read shape)
- Modify: `registry.py` (PATCH takes `storage`; GET shows it), `model.py` (row to JSON), `audit.py` if a new action name is needed, `deploy/compose.yml` (secrets env on tenants), `contracts/tenants.md`, `contracts/tenants.openapi.yaml`
- Test: `modules/tenants/tests/test_event_storage.py`

**Interfaces:**
- Produces in the API:
  - `PATCH /api/tenants/registry/{tenant_id}` takes `storage`, which is either `{"kind":"platform"}` or `{"kind":"s3","endpoint":"https://…","region":"…","bucket":"…","prefix":"…","path_style":bool,"access_key_id":"…","secret":"…"}`.
  - When `secret` is left out, the current target's sealed secret is kept, so a PATCH that only fixes the region need not retype it.
  - The registry read shows `storage` without `secret`, plus `secret_set: true`.
  - A change retires the current target (`retired_at = now()`, Q3 A) and inserts the new one.
- Produces in Python: `async current_target(conn, tenant_id) -> Target | None` and `async target_by_id(conn, tenant_id, target_id) -> Target`, used by Tasks 3 and 4.
- Validation, 422 `invalid_request`: `endpoint` has scheme `http` or `https`, a host, and no user info, query or fragment; `bucket` is 3–63 characters of `[a-z0-9.-]`; `prefix` is empty or ends in `/` and has no `..`; `secret` is 1–256 characters; `access_key_id` is 1–128 characters.

- [ ] **Step 1: Write the failing tests:**
  - `test_superadmin_sets_s3_storage`
  - `test_event_admin_cannot_set_storage` (403)
  - `test_secret_never_read_back`: the GET, the platform audit list, the published `tenants.tenant.changed` payload and captured log records contain neither the secret nor its sealed token.
  - `test_secret_sealed_with_tenant_aad`: the stored token opens with aad `tenants:storage:demo:<id>`, and not with another tenant's aad.
  - `test_patch_without_secret_keeps_it`
  - `test_change_retires_old_target`
  - `test_back_to_platform_retires_target`
  - `test_invalid_endpoint_rejected` (parametrised: `ftp://`, `https://u:p@h`, no host, query)
  - `test_storage_change_audited_and_emitted`: `changed` names `storage`, and the old and new values carry no secret.
- [ ] **Step 2:** Run → fails.
- [ ] **Step 3:** Implement. Emit the existing `tenants.tenant.changed` with `storage` in `changed`, the way `storage_quota_bytes` is emitted. Update `contracts/tenants.md`: a new "Event storage" paragraph after "Storage quota", the tenant fields table, and the registry PATCH line. Update the OpenAPI `Tenant` and `TenantPatch` schemas.
- [ ] **Step 4:** Run → passes. `scripts/check-contracts` → additive.
- [ ] **Step 5:** Commit `feat(tenants): the event storage setting, its secret sealed`.

### Task 3: Offer, forget, read URL, and the read (tenants internal)

**Files:**
- Modify: `modules/tenants/src/canccu_tenants/storage.py` (or a new `storage_items.py` if `storage.py` would pass about 400 lines), `app.py` (routes), `contracts/tenants/internal.openapi.yaml`, `contracts/tenants.openapi.yaml` (`StorageUsage.remote`), `contracts/tenants.md`
- Test: `modules/tenants/tests/test_storage_items.py`

**Interfaces:**
- Produces in the API. The caller's module must be its service identity, as for reserve; otherwise 403 `service_forbidden`.
  - `POST /internal/tenants/storage/offer?tenant_id=` with `{module, path, bytes}` → `{"moves": bool}`. When the event has no current target, or (Q2 A) the module is not one that moves, it answers `false` and records nothing. Otherwise it upserts `state='pending'`, `generation = generation + 1`, `target_id = current`, `attempts = 0`, `next_try_at = now()`. An offer for a row that is already `stored` with the same `bytes` leaves it alone (an idempotent re-offer).
  - `POST /internal/tenants/storage/forget?tenant_id=` with `{module, path}` → `{"local": bool}`. `local: true` means the row was missing or `pending`, so the module deletes its local file and releases the bytes as today. A `pending` row is deleted, and its `generation` is bumped first so that a running upload loses. A `stored` row turns into `deleting`, retried by the mover (`local: false`: the bytes were already released).
  - `POST /internal/tenants/storage/read-url?tenant_id=` with `{module, path}` → `{"url": "...", "expires_at": "..."}` for a `stored` row, or 404 `not_stored`.
  - `GET /api/tenants/current/storage` adds `remote`. It is `null` on the platform; otherwise it holds `bucket`, `pending_items`, `pending_bytes`, `failing_since` (oldest `next_try_at` among rows with `attempts > 0`, or `null`) and `last_error` (a code). The three internal paths that answer the usage shape return it too.
  - `MOVING_MODULES = ("screen", "tournament", "pizza")` (Q2 A)
- [ ] **Step 1: Write the failing tests:**
  - `test_offer_on_platform_event_does_not_move`
  - `test_offer_from_non_moving_module_does_not_move` (theming)
  - `test_offer_records_pending`
  - `test_reoffer_of_stored_same_size_is_noop`
  - `test_offer_other_module_forbidden`
  - `test_forget_pending_is_local`
  - `test_forget_stored_turns_deleting`
  - `test_read_url_for_stored_row` (the signature checks out against `s3.presign_get`)
  - `test_read_url_not_stored_404`
  - `test_usage_shows_remote_backlog`
  - `test_rows_isolated_by_tenant`: added to `test_leak.py`'s pattern; tenant B neither sees nor forgets A's rows.
- [ ] **Step 2:** Run → fails. **Step 3:** Implement and document. **Step 4:** Run → passes; `scripts/check-contracts` passes.
- [ ] **Step 5:** Commit `feat(tenants): offer, forget and read files kept in the event's bucket`.

### Task 4: The mover (tenants timers)

**Files:**
- Create: `modules/tenants/src/canccu_tenants/mover.py`
- Modify: `timers.py` (calls `mover.run_due(d)` after the existing work, in its own `try`, so a stuck bucket never stops the IP-check timers), `modules/tenants/README.md`
- Test: `modules/tenants/tests/test_mover.py`

**Interfaces:**
- Consumes `s3.put`, `s3.head`, `s3.delete`, `event_storage.target_by_id`, and the files root (`CANCCU_FILES_ROOT`, kit-py `tenant_files_dir`).
- Produces `async run_due(d, *, now=None, batch=8) -> None`.

Each round:
1. Claim up to `batch` rows, across tenants as `run_due` does: `UPDATE … SET claimed_until = now() + interval '15 min' WHERE state IN ('pending','deleting') AND next_try_at <= now() AND (claimed_until IS NULL OR claimed_until < now()) … RETURNING …, generation`.
2. For a `pending` row:
   - Stream the local file to `put` while computing its MD5. Check the ETag (quotes stripped) against the MD5, and check `head` against the size.
   - Then, in one tenant transaction: `UPDATE storage_items SET state='stored', claimed_until=NULL … WHERE … AND generation = $claimed`. If it matched, unlink the local file and subtract `bytes` from `storage_counts` (never below 0, as `release` does). If it did not match, delete the object just written (a stale upload).
   - A missing local file with the row still `pending` marks `last_error='failed'` and drops the row: nothing is left to move, and the module's repair recount stays right.
3. For a `deleting` row: `delete` the object, then delete the row.
4. On `S3Error(code)`: `attempts = attempts + 1`, `next_try_at = now() + least(60 s · 2^(attempts-1), 1 h)`, `last_error = code`, `claimed_until = NULL`. The local file is untouched. Nothing ever gives up.

- [ ] **Step 1: Write the failing tests** (fake bucket from Task 1, a temp files root):
  - `test_pending_file_moves_and_quota_drops`: the object holds the same bytes, the local file is gone, and the module's count drops by `bytes`.
  - `test_unreachable_keeps_local_and_backs_off`: file and count stay, `attempts == 1`, `next_try_at ≈ now + 60 s`, `last_error == 'unreachable'`. A second failure gives 120 s, and the cap is 1 h.
  - `test_retry_after_bucket_returns_moves_file`
  - `test_bad_etag_keeps_local_file`
  - `test_delete_during_upload_wins`: forget lands between PUT and finish, the object is deleted, and no row is left.
  - `test_reoffer_after_delete_uploads_again`
  - `test_deleting_row_removes_object_and_retries_on_failure`
  - `test_two_movers_claim_one_row_once` (two concurrent `run_due`, one PUT)
  - `test_retired_target_still_used_for_its_rows` (Q3 A)
  - `test_mover_failure_does_not_stop_ip_timers`
- [ ] **Step 2:** Run → fails. **Step 3:** Implement. **Step 4:** Run → passes.
- [ ] **Step 5:** README: a "Event storage" paragraph next to "Storage quota". Commit `feat(tenants): move offered files to the event's bucket, retried until they arrive`.

### Task 5: `eventFiles` (kit-ts)

**Files:**
- Create: `packages/kit-ts/src/event-files.ts`, `packages/kit-ts/test/event-files.test.ts`
- Modify: `packages/kit-ts/src/index.ts`, `packages/kit-ts/README.md`

**Interfaces:**
- Produces:
  - `eventFiles(module: string, service: ServiceIdentity, opts?: { tenantsUrl?, fetchFn?, timeoutMs?, root? }): EventFiles`. The options default as `tenantsStorage` does. Every method acts for the current tenant (`requireTenant`) and checks `path` as `tenantFile` does.
  - `offer(path: string, bytes: number): Promise<void>` logs and swallows a failed call (Review Focus 4): the file stays local.
  - `open(path: string): Promise<{ stream: Readable; size: number } | null>` tries the local file first. On `ENOENT` it calls `read-url` and fetches the object: `null` on 404 `not_stored`, `KitError` 503 `storage_unavailable` when the bucket or tenants cannot be reached.
  - `remove(path: string): Promise<{ localBytes: number }>` calls `forget`. When it answers `local`, it unlinks the local file and returns its size, which is what the caller releases from the quota; `0` means nothing to release. When tenants cannot be reached, it throws 503 `tenants_unavailable`, so the caller's delete fails whole and can be retried.
  - `localCopy(path: string): Promise<string>` returns the local path, or downloads the object to `<module tree>/tmp/remote-<random>` and returns that path. The caller removes it.
  - `reofferAll(): Promise<number>` offers every regular file under the module's tree except `tmp/`, and answers the count.
- [ ] **Step 1: Write the failing tests** with a fake `fetchFn` and a temp root:
  - `test_offer_posts_module_path_bytes`
  - `test_offer_failure_is_not_an_upload_failure`
  - `test_open_local_first`
  - `test_open_falls_back_when_local_vanishes`
  - `test_open_not_stored_is_null`
  - `test_open_bucket_down_is_503`
  - `test_remove_local_returns_bytes`
  - `test_remove_stored_returns_zero_and_keeps_no_file`
  - `test_path_escape_refused` (`../x`)
  - `test_local_copy_downloads_to_tmp`
  - `test_reoffer_all_skips_tmp`
- [ ] **Step 2:** `npx vitest run test/event-files.test.ts` → fails. **Step 3:** Implement. **Step 4:** Passes; `npm run lint && npm run typecheck` pass.
- [ ] **Step 5:** Commit `feat(kit): event files that may live in the event's bucket`.

### Task 6: The modules move their uploads (Q2 A)

**Files and changes:**
- **tournament:** `src/photos.ts` and `routes-finals.ts` / `routes-screens.ts`. Write as today, then `offer`. Serving (`routes-finals.ts:253`, `routes-screens.ts:131`) uses `open`. The AI read (`routes-screens.ts:153`) uses `open` and reads the stream into memory. Deletes use `remove` and release `localBytes`. `main.ts` gains an hourly `reofferAll` for tenants with files (`tenantsWithFiles`).
- **pizza:** `src/receipts.ts`. Write, then `offer`. `GET …/photo` (`receipts.ts:144`) and the AI read (`reader-routes.ts:87`) use `open`. `deleteReceiptFiles` (tenant deleted, retention) removes every receipt through `remove` before it deletes the folder, so the bucket copy goes too. Pizza reserves no quota today (a Follow-up), so `localBytes` is ignored. The hourly tick calls `reofferAll`.
- **screen:**
  - `assets/files.ts` `place()` offers after the rename. `collect()` uses `remove` and releases `localBytes`. `assets/serve.ts:67-94` and `internal-routes.ts:113-135` use `open`.
  - The photo wall goes through the same `place()`.
  - The deck render (`render/dispatch.ts:168`) uses `localCopy` and removes the temp copy after the job.
  - `assets/upkeep.ts`'s `sweepFiles` treats a file that `forget` reports as stored as present (it must not count it as an orphan), and its hourly run calls `reofferAll`.
  - Renders and bundles do not change (Q2 A).
- **Test:** each module's existing write, serve and delete test gains a case with a fake tenants that answers `moves: true`, then later `read-url`: `test_served_after_move`, `test_delete_after_move_forgets_remote`, `test_upkeep_reoffers_local_files` (screen), `test_retention_deletes_bucket_copy` (pizza). The existing tests stay green unchanged: a platform event answers `moves: false`, and every read is local.
- [ ] **Step 1:** Write the failing tests, module by module. **Step 2:** Watch them fail. **Step 3:** Change the code. **Step 4:** `npx vitest run <the touched test files>` in each module → pass.
- [ ] **Step 5:** Commit once per module: `feat(tournament): …`, `feat(pizza): …`, `feat(screen): …`.

### Task 7: Docs and the checks
- [ ] `contracts/tenants.md` "Event storage": the rules above, the Q-answers, and "an event on a bucket keeps its attendees' receipt photos there" (Q6 A). `setup/README.md` Files volume: files in an event's bucket are outside the platform's backup and restore; they are the event's own.
- [ ] Checks: `scripts/check-module` for `tenants`, `screen`, `tournament` and `pizza`, plus the kit-ts check; then `scripts/check-naming`, `scripts/check-tenancy`, `scripts/check-file-size`, `scripts/check-contracts` and `scripts/check-event-names`. All pass, and no file goes over about 400 lines (`storage.py` and `core.py` are near it: new code goes in new files).
- [ ] PR body: `Closes #949`; `Risk: high — a storage secret per event, every uploading module's files, personal data in the event's bucket`; `Tier: plan` → `feature` on execution; `Follow-up: tenant delete also deletes the event's bucket objects and targets (#150)`; `Follow-up: pizza receipts reserve no quota`; `Roadmap note: a bulk move between storages (Q3 B) if an event needs it`.

**Size:** about 3,000 changed lines; one package, one PR.
