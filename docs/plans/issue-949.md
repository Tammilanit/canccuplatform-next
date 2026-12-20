# Plan: issue #949 — per-event storage

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, task by task, test first. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** D25 for every module's files (D31 note): an event keeps its files on the platform volume within its quota (the default) or in its own S3-compatible bucket; when the bucket is unreachable the item stays on the platform and is retried, so nothing is lost.

**Architecture:** the platform volume is always the first stop. A module writes a file exactly as it does today: reserve, write, rename. Then it *offers* the file to tenants. tenants alone holds the event's bucket setting and its sealed secret. The event's admins set it on admin's Event page (a Storage section, as the person, right `tenants.event.write`), and the superadmin on the registry; either way tenants tests the bucket (a small PUT, HEAD and DELETE) before it saves, and only to an address its guard allows. Its mover runs in the 30 s timers loop, uploads each offered file to the bucket and checks the copy. Only then does it delete the local file and release its bytes from the quota. A failed upload leaves the file where it was and retries with backoff, for ever. To read a file that has moved, a module asks tenants for a short-lived presigned URL and streams the object through its own handler, so browsers and screens never see the bucket. Deletes go through tenants too, and a remote delete is retried until it succeeds (personal data: pizza receipts).

**Tech stack:** tenants (Python, Starlette, asyncpg, httpx; SigV4 in-module, no new dependency, Q5 A); admin (Python, the Event page's server-drawn sections); kit-ts (`eventFiles`); the TypeScript modules screen, tournament and pizza; contracts `tenants.md` and its OpenAPI files.

**Status:** the product owner answered on 2026-12-08: **Q1 B** (the event's admins set it too, with a Test connection that must pass before a save), **Q2 A, Q3 A, Q4 A, Q5 A** (the lead's decision) and **Q6 A**. Q1 B adds a Storage section to admin's Event page, so it has a mini design gate: the mockup [issue-949-storage.svg](issue-949-storage.svg). The product owner OK'd the plan and the mockup on 2026-12-08, with one addition: a **How do I get a bucket?** link under "The event's own S3 bucket", to a short, provider-neutral help page (Task 8, Task 9). Executing.

**Spec:** [issue #949](https://github.com/Tammilanit/canccuplatform-next/issues/949). Step 7 plan: [docs/briefs/step-7-tournament.md](../briefs/step-7-tournament.md) (Footage; the issue's entry under "The final issue set"). Decisions: [D25 and D31](../briefs/step-7-tournament/decisions.md). The quota rules: [contracts/tenants.md, Storage quota](../../contracts/tenants.md#storage-quota).

## Questions for the product owner, and the answers (2026-12-08)

**Q1. Who sets an event's storage?**
- **A.** The superadmin only, on `PATCH /api/tenants/registry/{tenant_id}`, like `storage_quota_bytes`. The event's organiser hands the bucket details to the superadmin.
- **B.** Event admins too, with a new right `tenants.storage.write`.
- **Recommendation: A.** The setting holds a secret, and tenants then sends requests to an address someone typed in. With A, only the person who already runs the platform can point it at an address. B would also need a block on private and Docker-network addresses (SSRF), plus a settings page with screenshots. That makes the package bigger and riskier for little gain at the first events.
- **Answer: B**, with no new right: the right that guards the event's main settings, `tenants.event.write` (the Basics section's right). The superadmin keeps the registry path of A. The form has a **Test connection** that must pass before a save (a small PUT, HEAD and DELETE). The secret is write-only: never shown back, only "set · last tested <time>". The address guard B needs is Task 3; the admin section is Task 8, drawn in [issue-949-storage.svg](issue-949-storage.svg). With the plan's OK the product owner added a one-line help link, **How do I get a bucket?**, under "The event's own S3 bucket" (Task 8).

**Q2. Which files go to the bucket (D31: "space for other files than the tourney footage")?**
- **A.** What people upload, which is what grows:
  - screen's assets (images, videos, decks) and photo-wall photos;
  - tournament's champion photos and score screenshots (and #951's clips and photos, built on this);
  - pizza's receipt photos.
- **B.** A, plus theming's packages, screen's slide renders, admin's event profile and the venue floor plan.
- **Answer: A.** The B-only files are small. They are also what the event needs to look right at all: the theme CSS on every page, the renders on every screen. If they stay on the platform, an unreachable bucket can never blank a screen or unstyle the hub. Screen's player bundles are platform files and never move.

**Q3. What happens to files already in the bucket when the setting changes (another bucket, or back to the platform)?**
- **A.** The change applies to new files only. The old bucket stays readable and deletable, with its sealed credentials, until its last file is gone. Nothing moves on its own.
- **B.** The mover moves every file to the new place (bucket to bucket, or back to the volume within the quota).
- **C.** The change is refused while the old bucket still holds files.
- **Answer: A.** No file is ever cut off, and nothing gets copied in bulk during a weekend. B can come later if an event needs it. A `Roadmap note` records that.

**Q4. What does the quota count for an event on a bucket?**
- **A.** Only the bytes on the platform volume: files still waiting to move, plus the files that stay on the platform (Q2). A file in the bucket is released from the quota. The event's bucket has its own limits.
- **B.** Every file, wherever it is.
- **Answer: A.** The quota protects the shared disk, and B would defeat the point of D25. While the bucket is unreachable, the quota caps how much can pile up locally. When it is full, new uploads get the usual 413 `storage_quota_exceeded`, and no file already taken is lost.

**Q5. The S3 client.**
- **A.** A small SigV4 signer in tenants (`s3.py`, about 150 lines). It does PUT, HEAD and DELETE with header signatures, and presigned GET. It is tested against the examples AWS publishes. No new dependency.
- **B.** `aiobotocore` (botocore and its dependencies) in tenants.
- **Answer: A** (the lead's decision). Four calls do not justify a large dependency tree in the container that holds every event's secrets. The signer is plain HMAC-SHA256 over documented strings, and the published examples pin it.

**Q6. Personal data in the event's bucket.** Pizza's receipt photos are personal data, and under Q2 A they would move to a bucket the event runs. Retention and privacy deletes reach the bucket (Task 5: a remote delete is retried until it succeeds).
- **A.** Allowed. The event chose its bucket and is the controller of that data.
- **B.** Receipts always stay on the platform.
- **Answer: A**, and the contract says so in one line: an event on a bucket keeps its attendees' receipt photos there.

## Global constraints
- The contract changes are additive only: a new field `storage` on the registry row, the event's own storage paths (Task 2), new internal paths, and a new `remote` part in the storage read ([0029](../decisions/0029-additive-contracts-ship-with-consumers.md)). They ship in this PR with their code.
- Migration `006_event_storage.sql` is additive: two new tables, each with `ENABLE` and `FORCE ROW LEVEL SECURITY`, policy `lanstage_tenant` and `GRANT … TO lanstage_tenants_app`, as in `002_storage.sql`. `scripts/check-tenancy` passes.
- The secret is sealed with kit-py `SecretBox`, with aad `tenants:storage:<tenant_id>:<target_id>`. No read, log line, audit entry, event, error message or admin page ever contains it, and no form field is ever filled with it. A read shows `secret_set: true` and `tested_at`.
- **A stored secret goes only where it was tested:** a save or a test that leaves the secret out reuses the stored one only when `endpoint`, `bucket` and `access_key_id` are unchanged; otherwise it is 422 `secret_required`. So nobody who can open the form can send the event's key to an address of their own.
- **The address guard** (Q1 B, Task 3): a target the event's admins set must be `https`, port 443, and its host must resolve only to public addresses: no loopback, private (RFC 1918, `fc00::/7`), link-local (`169.254.0.0/16` with the cloud metadata address, `fe80::/10`), CGNAT and Tailscale (`100.64.0.0/10`), unspecified, multicast or reserved address, and none of the platform's own hostnames. The check runs at every connection, not only at save, and the request goes to the address that was checked (no second lookup), so a name that changes its answer (DNS rebinding) cannot reach the Docker network. A target the superadmin sets on the registry may be `http` and private (a platform-run MinIO at the venue): its row carries `set_by = 'platform'` and the guard lets it through. An event admin's save always makes a guarded target.
- **Test connection** writes `<prefix>lanstage-test/<random>.txt` (16 bytes), HEADs it (size must match) and DELETEs it, 10 s per step. It answers which step failed and a code, never the bucket's response body. At most 10 tests per event in 10 minutes (counted from the audit's `tenants.storage.tested` entries), else 429 `rate_limited`.
- Presigned URLs live for 300 s, stay in module memory only, and are never logged or sent to a client.
- Object key: `<prefix><module>/<path inside the module's tree>`. It mirrors `/files/<tenant>/<module>/`, so a bucket can be copied back onto the volume as it is. `tenantFile`'s path check guards every key.
- No redirect is followed on any bucket request. A response body is never logged; only an error code is stored: `unreachable`, `blocked` (the address guard), `denied`, `no_bucket`, `integrity` or `failed`.
- `LANSTAGE_SECRETS_KEY` and `LANSTAGE_SECRETS_KEYS_RETIRED` go on the tenants container in `deploy/compose.yml`, with the same default as the other containers.
- No event, venue or host names. Tests use `bucket.example.test`, the tenant `demo` and the module names that exist.
- Lean scope: one Storage section on the existing Event page and no new page (Q1 B), no bulk move (Q3 A), no cache in front of the bucket, and no change to tenant delete, which does not exist yet (`registry.py:177`). Its comment gains the line "also delete the event's bucket objects and targets" (a Follow-up).

## Review Focus
1. **A file offered, then deleted before the mover gets to it** (screen's content-addressed files are deleted and re-uploaded under the same name). The last call wins: each row carries a `generation`, the mover's finishing UPDATE matches it, and a stale upload's object is deleted. Pinned by Task 5 `test_delete_during_upload_wins` and `test_reoffer_after_delete_uploads_again`.
2. **The bucket answers 200 but the copy is short or wrong.** The local file is deleted only when the PUT's ETag equals the MD5 the mover computed while streaming, and a HEAD shows the same size. Pinned by Task 5 `test_bad_etag_keeps_local_file`.
3. **A reader opens the file while the mover deletes it.** `open` falls back to the bucket on `ENOENT`; a stream already open keeps reading (Linux unlink semantics). Pinned by Task 6 `test_open_falls_back_when_local_vanishes`.
4. **The offer call fails because tenants is down after the write.** The file stays local and is served from there. Nothing is lost, but it never moves. Each module's existing hourly upkeep (screen, theming) or a new kit `reofferAll` (tournament, pizza) offers every local file again: offers are idempotent on the same generation. Pinned by Task 6 `test_offer_failure_is_not_an_upload_failure` and Task 7 `test_upkeep_reoffers_local_files`.
5. **Two tenants' containers race on one row** (every container runs the timers). A row is claimed with a conditional UPDATE that sets `claimed_until = now() + 15 min`, and only the claimer touches the file. Pinned by Task 5 `test_two_movers_claim_one_row_once`.
6. **An event admin points the bucket at the platform's own network** (SSRF, Q1 B): `http://tenants:8000/`, `169.254.169.254`, a Tailscale address, or a public name that later answers `10.0.0.5`. The guard checks every address a name resolves to at each connection, and the request goes to the checked address with the name only in `Host` and TLS SNI. The modules' bucket reads (`eventFiles.open`) use the address tenants checked too. Pinned by Task 3 `test_private_addresses_refused` (parametrised), `test_rebinding_name_refused_at_connect` and Task 6 `test_open_connects_to_pinned_address`.
7. **The secret leaves the event.** It is never read back or put in a form, and a stored secret is reused only for the same endpoint, bucket and key id. Pinned by Task 2 `test_secret_never_read_back`, `test_new_endpoint_needs_secret` and Task 8 `test_secret_field_always_empty`.

---

### Task 1: The tables and the signer (tenants)

**Files:**
- Create: `modules/tenants/migrations/006_event_storage.sql`, `modules/tenants/src/lanstage_tenants/s3.py`, `modules/tenants/tests/fake_s3.py` (an in-process ASGI fake bucket mounted on an `httpx.MockTransport`; no network), `modules/tenants/tests/test_s3.py`

**Interfaces:**
- Produces, in the tables:
  - `storage_targets(id bigserial, tenant_id, endpoint text, region text, bucket text, prefix text, path_style bool, access_key_id text, secret_sealed text, set_by text CHECK (set_by IN ('event','platform')), tested_at timestamptz, created_at, retired_at timestamptz NULL)`. An event's current target is its one row with `retired_at IS NULL`; a partial unique index enforces that.
  - `storage_items(tenant_id, module, path, bytes bigint, generation bigint, target_id bigint NULL, state text CHECK (state IN ('pending','stored','deleting')), attempts int, next_try_at, claimed_until, last_error text NULL, updated_at, PRIMARY KEY (tenant_id, module, path))`, with an index on `(state, next_try_at)`.
- Produces in `s3.py`:
  - `Target(endpoint, region, bucket, prefix, path_style, access_key_id, secret)`, a frozen dataclass whose `__repr__` hides `secret`.
  - `sign_headers(target, method, key, headers, now) -> dict`
  - `presign_get(target, key, now, expires=300) -> str`
  - `async put(client, target, key, stream, size, now) -> str`, which returns the ETag
  - `async head(client, target, key, now) -> int | None`
  - `async delete(client, target, key, now) -> None`
  - `S3Error(code)`, where `code` is one of the codes in Global constraints. Transport errors map to `unreachable`, 403 to `denied`, `NoSuchBucket` to `no_bucket`, any other code to `failed`. httpx is called with `follow_redirects=False`.
  - Every request function takes `address: str | None`. With an address (Task 3) the request goes to that IP, with the endpoint's host in `Host` and in httpx's `sni_hostname` extension, so TLS still checks the bucket's certificate; the signature covers the host name as before.

- [ ] **Step 1: Write the failing tests** in `test_s3.py`:
  - `test_signature_matches_aws_example`: AWS SigV4 documentation's GET-object example (`examplebucket`, key `test.txt`, `Range: bytes=0-9`, 20130524T000000Z, `us-east-1`). The `Authorization` header equals the documented `f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41` signature.
  - `test_presign_matches_aws_example` (copy both expected values from the AWS page when writing the tests): the documented presigned-URL example's `X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404`.
  - `test_put_and_head_against_the_fake`, `test_unreachable_maps_to_code`, `test_403_maps_to_denied`, `test_redirect_is_not_followed`.
  - `test_target_repr_hides_secret`.
- [ ] **Step 2:** `pytest tests/test_s3.py` → fails (no module).
- [ ] **Step 3:** Write the migration and `s3.py`. Header auth uses `x-amz-content-sha256: UNSIGNED-PAYLOAD` for PUT (S3 and MinIO accept it), so a 200 MB clip is streamed, not hashed twice. Path style is `endpoint/bucket/key`; virtual host style is `bucket.endpoint/key`.
- [ ] **Step 4:** `pytest tests/test_s3.py` → passes. `scripts/check-tenancy` → passes.
- [ ] **Step 5:** Commit `feat(tenants): storage targets and items tables, and a SigV4 client`.

### Task 2: The setting (tenants: the event's own paths and the registry)

**Files:**
- Create: `modules/tenants/src/lanstage_tenants/event_storage.py` (the setting: parse, validate, seal, read shape, save), `modules/tenants/src/lanstage_tenants/event_storage_routes.py` (the event's own paths)
- Modify: `registry.py` (PATCH takes `storage`; GET shows it), `model.py` (row to JSON), `app.py` (routes), `deploy/compose.yml` (secrets env on tenants), `contracts/tenants.md`, `contracts/tenants.openapi.yaml`
- Test: `modules/tenants/tests/test_event_storage.py`

**Interfaces:**
- The setting's shape, `StorageSetting`: `{"kind":"platform"}` or `{"kind":"s3","endpoint":"https://…","region":"…","bucket":"…","prefix":"…","path_style":bool,"access_key_id":"…","secret":"…"}`. The read shape, `StorageTarget`, leaves out `secret` and adds `secret_set`, `tested_at`, `set_by` and `version` (the current target's id, `0` on the platform).
- Produces in the API (Q1 B; right `tenants.event.write`, which also guards the event's name, dates and time zone; follows `admin_access` like every right):
  - `GET /api/tenants/current/storage/target` → `StorageTarget`.
  - `POST /api/tenants/current/storage/target/test` with a `StorageSetting` → `{"ok": true, "tested_at"}` or `{"ok": false, "step": "resolve"|"put"|"head"|"delete", "code"}` (Task 3). Audited as `tenants.storage.tested` (endpoint, bucket and the result; never the secret).
  - `PUT /api/tenants/current/storage/target` with a `StorageSetting` and `version`. An `s3` setting runs the same test first, in the request; a failed test is 422 `storage_test_failed` with `step` and `code`, and nothing is saved. A stale `version` is 409 `version_conflict`. The saved target has `set_by = 'event'` and `tested_at = now()`.
- The superadmin's path (Q1 A stays): `PATCH /api/tenants/registry/{tenant_id}` takes `storage` (a `StorageSetting`), runs the same test, and saves with `set_by = 'platform'`. The registry read shows `storage` as a `StorageTarget`.
- Both paths: when `secret` is left out, the current target's sealed secret is kept, but only when `endpoint`, `bucket` and `access_key_id` are unchanged; otherwise 422 `secret_required`. A change retires the current target (`retired_at = now()`, Q3 A) and inserts the new one; `{"kind":"platform"}` retires it and inserts nothing. Audited, and `tenants.tenant.changed` is emitted with `storage` in `changed`, the way `storage_quota_bytes` is.
- Produces in Python: `async current_target(conn, tenant_id) -> Target | None` and `async target_by_id(conn, tenant_id, target_id) -> Target`, used by Tasks 4 and 5.
- Validation, 422 `invalid_request`: `endpoint` has scheme `http` or `https`, a host, and no user info, path, query or fragment; `bucket` is 3–63 characters of `[a-z0-9.-]`; `region` is 1–32 characters of `[a-z0-9-]`; `prefix` is empty or ends in `/`, at most 200 characters, with no `..`; `secret` is 1–256 characters; `access_key_id` is 1–128 characters. The event's own path also needs `https` (Task 3).

- [ ] **Step 1: Write the failing tests:**
  - `test_event_admin_sets_s3_storage`: with `tenants.event.write`, PUT saves it (`set_by` `event`, `tested_at` set) after the fake bucket saw a PUT, a HEAD and a DELETE of a `lanstage-test/` key.
  - `test_without_right_cannot_set_storage` (403 `missing_right`, for GET, test and PUT).
  - `test_failed_test_saves_nothing`: the fake bucket refuses the PUT → 422 `storage_test_failed`, `step` `put`, `code` `denied`; the old target stays current.
  - `test_superadmin_sets_storage_on_registry` (`set_by` `platform`).
  - `test_secret_never_read_back`: the GETs, the test answer, the platform audit list, the published `tenants.tenant.changed` payload and captured log records contain neither the secret nor its sealed token.
  - `test_secret_sealed_with_tenant_aad`: the stored token opens with aad `tenants:storage:demo:<id>`, and not with another tenant's aad.
  - `test_put_without_secret_keeps_it` (only `region` changed).
  - `test_new_endpoint_needs_secret`: a changed `endpoint`, `bucket` or `access_key_id` without `secret` is 422 `secret_required`, for test and save.
  - `test_stale_version_conflicts` (409).
  - `test_change_retires_old_target`, `test_back_to_platform_retires_target`.
  - `test_invalid_setting_rejected` (parametrised: `ftp://`, `https://u:p@h`, no host, a path, a query, a bucket with `_`, a prefix with `..`).
  - `test_storage_change_audited_and_emitted`: `changed` names `storage`, and the old and new values carry no secret.
  - `test_tests_rate_limited`: the 11th test in 10 minutes is 429 `rate_limited`.
- [ ] **Step 2:** Run → fails.
- [ ] **Step 3:** Implement. Update `contracts/tenants.md`: a new "Event storage" paragraph after "Storage quota", the tenant fields table, the registry PATCH line, and `tenants.event.write` in the rights list ("…, the event's storage"). Update the OpenAPI: `StorageSetting`, `StorageTarget`, the three paths, and `Tenant` and `TenantPatch`.
- [ ] **Step 4:** Run → passes. `scripts/check-contracts` → additive.
- [ ] **Step 5:** Commit `feat(tenants): the event storage setting, tested before it is saved, its secret sealed`.

### Task 3: The address guard and Test connection (tenants)

**Files:**
- Create: `modules/tenants/src/lanstage_tenants/storage_guard.py`, `modules/tenants/tests/test_storage_guard.py`
- Modify: `event_storage.py` (the test calls it), `s3.py` callers (pass the checked address)

**Interfaces:**
- Produces:
  - `async check(target, *, set_by, resolver=default) -> str`: resolves the endpoint's host and answers the address to connect to. For `set_by='event'` it refuses (`S3Error('blocked')`) `http`, a port other than 443, any resolved address that is not global (Python's `ipaddress` `is_global`, plus `100.64.0.0/10` and the IPv4-mapped forms), and the platform's own hostnames (the tenants hostnames table and `LANSTAGE_SUPERADMIN_HOSTNAME`). For `set_by='platform'` it only resolves. A host that resolves to nothing is `unreachable`.
  - `async test_target(client, target, *, set_by, now) -> TestResult`: `check`, then PUT 16 random bytes to `<prefix>lanstage-test/<random>.txt`, HEAD (size must be 16), DELETE, each with a 10 s timeout. It answers the first step that failed (`resolve`, `put`, `head` or `delete`) and its code. The test object is deleted even when HEAD fails.
- The mover (Task 5) and read-url (Task 4) call `check` for every connection with the target's own `set_by`, so a name that changes its answer after the save is refused then, and its files stay on the platform and are retried (`last_error = 'blocked'`).
- [ ] **Step 1: Write the failing tests** (a fake resolver; no network):
  - `test_private_addresses_refused` (parametrised: `127.0.0.1`, `10.0.0.5`, `172.18.0.3` (a Docker network), `192.168.1.10`, `169.254.169.254`, `100.100.1.1`, `::1`, `fd7a:115c:a1e0::1`, `fe80::1`, `::ffff:10.0.0.5`, `0.0.0.0`).
  - `test_name_with_one_private_answer_refused` (one public and one private answer).
  - `test_http_and_other_ports_refused_for_event`.
  - `test_platform_hostname_refused`.
  - `test_platform_target_may_be_private` (`set_by='platform'`, `http://10.0.0.5:9000`).
  - `test_rebinding_name_refused_at_connect`: saved while public, the resolver now answers `10.0.0.5`, and the mover's next round stores `blocked` and keeps the file.
  - `test_request_goes_to_checked_address`: the transport sees the IP in the URL and the name in `Host` and SNI.
  - `test_connection_test_steps`: all pass → `ok`; PUT denied → `put`/`denied`; HEAD size wrong → `head`/`integrity`, and the DELETE still ran.
- [ ] **Step 2:** Run → fails. **Step 3:** Implement. **Step 4:** Run → passes.
- [ ] **Step 5:** Commit `feat(tenants): event buckets reach only public addresses, checked at every connection`.

### Task 4: Offer, forget, read URL, and the read (tenants internal)

**Files:**
- Modify: `modules/tenants/src/lanstage_tenants/storage.py` (or a new `storage_items.py` if `storage.py` would pass about 400 lines), `app.py` (routes), `contracts/tenants/internal.openapi.yaml`, `contracts/tenants.openapi.yaml` (`StorageUsage.remote`), `contracts/tenants.md`
- Test: `modules/tenants/tests/test_storage_items.py`

**Interfaces:**
- Produces in the API. The caller's module must be its service identity, as for reserve; otherwise 403 `service_forbidden`.
  - `POST /internal/tenants/storage/offer?tenant_id=` with `{module, path, bytes}` → `{"moves": bool}`. When the event has no current target, or (Q2 A) the module is not one that moves, it answers `false` and records nothing. Otherwise it upserts `state='pending'`, `generation = generation + 1`, `target_id = current`, `attempts = 0`, `next_try_at = now()`. An offer for a row that is already `stored` with the same `bytes` leaves it alone (an idempotent re-offer).
  - `POST /internal/tenants/storage/forget?tenant_id=` with `{module, path}` → `{"local": bool}`. `local: true` means the row was missing or `pending`, so the module deletes its local file and releases the bytes as today. A `pending` row is deleted, and its `generation` is bumped first so that a running upload loses. A `stored` row turns into `deleting`, retried by the mover (`local: false`: the bytes were already released).
  - `POST /internal/tenants/storage/read-url?tenant_id=` with `{module, path}` → `{"url": "...", "address": "...", "expires_at": "..."}` for a `stored` row, or 404 `not_stored`. `address` is the one the guard checked (Task 3), and the module connects to it; a refused address is 503 `storage_unavailable`.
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

### Task 5: The mover (tenants timers)

**Files:**
- Create: `modules/tenants/src/lanstage_tenants/mover.py`
- Modify: `timers.py` (calls `mover.run_due(d)` after the existing work, in its own `try`, so a stuck bucket never stops the IP-check timers), `modules/tenants/README.md`
- Test: `modules/tenants/tests/test_mover.py`

**Interfaces:**
- Consumes `s3.put`, `s3.head`, `s3.delete`, `event_storage.target_by_id`, and the files root (`LANSTAGE_FILES_ROOT`, kit-py `tenant_files_dir`).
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

### Task 6: `eventFiles` (kit-ts)

**Files:**
- Create: `packages/kit-ts/src/event-files.ts`, `packages/kit-ts/test/event-files.test.ts`
- Modify: `packages/kit-ts/src/index.ts`, `packages/kit-ts/README.md`

**Interfaces:**
- Produces:
  - `eventFiles(module: string, service: ServiceIdentity, opts?: { tenantsUrl?, fetchFn?, timeoutMs?, root? }): EventFiles`. The options default as `tenantsStorage` does. Every method acts for the current tenant (`requireTenant`) and checks `path` as `tenantFile` does.
  - `offer(path: string, bytes: number): Promise<void>` logs and swallows a failed call (Review Focus 4): the file stays local.
  - `open(path: string): Promise<{ stream: Readable; size: number } | null>` tries the local file first. On `ENOENT` it calls `read-url` and fetches the object with `node:https` (or `node:http` for a platform target), its `lookup` pinned to the `address` tenants answered, and no redirect followed: `null` on 404 `not_stored`, `KitError` 503 `storage_unavailable` when the bucket or tenants cannot be reached.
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
  - `test_open_connects_to_pinned_address`: a local HTTP server stands in for the bucket under a name that does not resolve; the read reaches it only through the pinned address, and a 302 from it is not followed.
  - `test_remove_local_returns_bytes`
  - `test_remove_stored_returns_zero_and_keeps_no_file`
  - `test_path_escape_refused` (`../x`)
  - `test_local_copy_downloads_to_tmp`
  - `test_reoffer_all_skips_tmp`
- [ ] **Step 2:** `npx vitest run test/event-files.test.ts` → fails. **Step 3:** Implement. **Step 4:** Passes; `npm run lint && npm run typecheck` pass.
- [ ] **Step 5:** Commit `feat(kit): event files that may live in the event's bucket`.

### Task 7: The modules move their uploads (Q2 A)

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

### Task 8: The Storage section on admin's Event page (Q1 B)

The mockup: [issue-949-storage.svg](issue-949-storage.svg), in the Event page's card style (packages/ui's card, field, radio, switch, notice and chip classes; no new CSS). The section sits after Organisers and before Privacy, anchored `#storage`.

**Files:**
- Create: `modules/admin/src/lanstage_admin/event_storage.py` (the section's view and its routes; `event_pages.py` is at 331 lines, so the new code stays out of it), `modules/admin/src/lanstage_admin/help_page.py` (the help page), `docs/operations/event-bucket.md`, `modules/admin/tests/test_event_storage.py`
- Modify: `event_pages.py` (`READS` gains `storage_target`; the routes; `refused` learns `storage_test_failed`, `secret_required` and `rate_limited`), `event_widgets.py` (`EventData.storage_target`, `storage_target_status`), `event_views.py` (the section in `event_view`; Privacy's "Files: … used" line moves into the Storage section, which says it beside the backlog), `scripts/demo-screenshots-pages.mjs` (shots of the section's states and the help page), `modules/admin/Dockerfile` (copies the help doc), `modules/admin/README.md`

**What it shows:**
- **Where files go:** two radios, *The platform* (the default chip; "Files stay on the platform's disk, within the event's space") and *The event's own S3 bucket*. The bucket's fields show under the second: Endpoint (`https://…`), Region, Bucket, Folder in the bucket (optional, the `prefix`), a switch *Path-style addresses* (hint: "For MinIO and most S3-compatible services"), Access key ID, and Secret key.
- **How do I get a bucket?** (the product owner, 2026-12-08): a one-line link under *The event's own S3 bucket*, in every state that shows the radios, to a short, provider-neutral help page. Its text is one file, `docs/operations/event-bucket.md`: sign up with an S3-compatible provider, create a bucket, create an access key limited to that bucket, copy the endpoint, region, bucket, key and secret into the form, then Test connection. It names a few providers as examples (Cloudflare R2, Backblaze B2, Hetzner, UpCloud, AWS S3) and says that a self-hosted MinIO or Garage needs *Path-style addresses*. Admin serves it at `GET /admin/event/storage/help` (the file is copied into admin's image and drawn as a plain page in the shared style by a small converter for the headings, lists, paragraphs and inline code the file uses), so an organiser reads it without access to the repo, and the docs and the page never differ.
- **The secret is write-only:** the Secret key field is a password field that is always empty. When a secret is set, its hint says "Set · last tested <time in the event's zone>. Leave empty to keep it." The page never carries the secret, and a refused save never refills it.
- **Test connection** (a secondary button) and **Save** (primary). With JavaScript, Test posts the fields to `POST /admin/event/storage/test` and shows the answer in the section without leaving the page, so a typed secret stays in its field; Save is disabled until a test passes for the values now in the form, and any edit disables it again. Without JavaScript, Save still runs the test, in tenants, before it saves (Task 2), so the rule holds either way.
- **The states** (the mockup draws each):
  - *Not set:* the platform radio chosen, the platform space line and bar ("Platform space: 2.4 GB of 10 GB used."), and Save. Choosing the bucket opens its fields and Test connection.
  - *Set and tested:* the bucket's fields filled (not the secret), an ok chip "Connected · tested Sat 18:02", the test's answer ("Test passed: wrote, read back and deleted a test file.") and "0 files waiting. Platform space: …".
  - *Unreachable with files waiting:* a warn chip "Can't reach · since 14:05" and a warn notice "Your bucket hasn't answered since 14:05 (unreachable). 37 files (1.2 GB) wait on the platform and are tried again, at least every hour. Nothing is lost. If the platform space fills up, new uploads stop until the files can move.", the platform space bar, and the form below to fix the setting and test again (Save disabled after the failed test).
  - *Test failed:* the test's answer under the fields ("Test failed: couldn't reach s3.example.test (unreachable)."); after a no-JavaScript Save, a warn notice "Not saved." with the same sentence. One sentence per step and code, never the bucket's own text.
  - *Read only* (no `tenants.event.write`): the values in words (Where files go, Endpoint, Bucket, Folder, "Secret key: set"), the backlog notice if any, and "Only the event's admins can change this."
- **Admin's routes**, as the person, through `TenantsApi` (`event_owners.py`), like every other section: `POST /admin/event/storage/test` (answers the section's fragment, or JSON for the script) and `POST /admin/event/storage` (save: PUT with `version`). Both need `admin.settings.read` to reach and leave the real check to tenants (`tenants.event.write`), as the Basics section does.

- [ ] **Step 1: Write the failing tests** (the fake tenants of `conftest.py` answers the new paths):
  - `test_storage_section_not_set`: platform radio checked, platform space line, no bucket fields filled.
  - `test_storage_section_set_and_tested`: fields filled from `StorageTarget`, the chip with the last tested time in the event's zone.
  - `test_secret_field_always_empty`: the page's HTML, a refused save and a test answer never contain the secret the person typed or a sealed token; the secret input has no `value`.
  - `test_unreachable_shows_backlog`: with `remote.failing_since`, `pending_items` and `pending_bytes`, the warn notice says when, how many and how big.
  - `test_test_connection_posts_as_person`: the fake tenants sees `POST /api/tenants/current/storage/target/test` with the typed fields and the person's cookie; `ok` and a failed step each answer their sentence.
  - `test_save_sends_version_and_setting` and `test_save_without_secret_leaves_it_out` (an empty Secret key field is not sent).
  - `test_save_refused_test_failed_keeps_typed_but_not_secret`: 422 `storage_test_failed` answers the section again with what was typed, except the secret, and the step's sentence.
  - `test_save_conflict` (409), `test_rate_limited_says_wait` (429).
  - `test_storage_read_only_without_right`: 403 from the target read → the words, no form.
  - `test_privacy_no_longer_shows_files_line`: the line moved to Storage.
  - `test_help_link_under_bucket_choice` and `test_help_page_serves_the_doc`: the link points to `/admin/event/storage/help`, which answers 200 with the doc's steps and the provider names, to anyone who may read the Event page.
- [ ] **Step 2:** `pytest tests/test_event_storage.py` → fails. **Step 3:** Implement. **Step 4:** Passes; the admin module's check command passes.
- [ ] **Step 5:** Screenshots: add the section's states to `scripts/demo-screenshots-pages.mjs` (`admin-event-storage`, at 1280 and 390 px; the demo stack's event is on the platform, so the shot of the bucket states uses the dev seed's fake target, or the existing `admin-event` shot scrolled to `#storage` if the seed cannot hold one). Put them next to the mockup in the PR body.
- [ ] **Step 6:** Commit `feat(admin): the event's own storage on the Event page, tested before it saves`.

### Task 9: Docs and the checks
- [ ] `docs/operations/event-bucket.md`, the help page (Task 8).
- [ ] `contracts/tenants.md` "Event storage": the rules above, the Q-answers, and "an event on a bucket keeps its attendees' receipt photos there" (Q6 A). `setup/README.md` Files volume: files in an event's bucket are outside the platform's backup and restore; they are the event's own.
- [ ] Checks: `scripts/check-module` for `tenants`, `admin`, `screen`, `tournament` and `pizza`, plus the kit-ts check; then `scripts/check-naming`, `scripts/check-tenancy`, `scripts/check-file-size`, `scripts/check-contracts` and `scripts/check-event-names`. All pass, and no file goes over about 400 lines (`storage.py` and `core.py` are near it: new code goes in new files).
- [ ] PR body: `Closes #949`; `Risk: high — a storage secret per event that event admins set, requests to an address they type (the guard), every uploading module's files, personal data in the event's bucket`; `Tier: plan` → `feature` on execution; `Follow-up: tenant delete also deletes the event's bucket objects and targets (#150)`; `Follow-up: pizza receipts reserve no quota`; `Roadmap note: a bulk move between storages (Q3 B) if an event needs it`.

**Size:** about 4,000 changed lines with Q1 B's guard and admin section; one package, one PR, under the 10,000-line limit.
