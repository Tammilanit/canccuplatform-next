# Plan: issue #1034 — dev-only full cleanup of a test run across modules, with a residue check (test harness H5)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, task by task, test first. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** one call removes everything a test run made under one Test Cup (tournament id) in every module, then each module reports what is left with the run's ids; the call prints `clean` or the list, and a second call is a no-op.

**Architecture:** the tournament module orchestrates. It gathers the run's **scope** (ids, people, files, event ids) once, keeps it in a dev-only ledger row so a rerun after a crash still knows it, removes its sessions the way its own remove does, then asks each other module to clean its own rows through a new dev-only internal endpoint pair (`/dev/cleanup`, `/dev/residue`). Modules never touch each other's data (AGENTS.md); the tournament reads only its own tables, the matches API and the public event streams. The tournament deletes its own rows last.

**Tech stack:** TypeScript (Fastify, `@lanstage/kit`) for tournament, matches, moments, screen; Python (Starlette, `lanstage_kit`) for agenda, notify, bot. Postgres under RLS, Valkey.

**Spec:** [issue #1034](https://github.com/Tammilanit/canccuplatform-next/issues/1034); the PO's "Tournament test playbook" §H5 (PO OK 2026-12-09). H1 (#1041) calls it; H2 (#1035) mints the `sim-<run>-<n>` users; H7 (#1039) adds the art copy.

## Global constraints
- **Dev only:** every new route is registered only when `loadConfig().version === "dev"` / `load_config().version == "dev"` (otherwise the path is a 404), and the CLI throws `Refused` before it connects, as `dev-seed-cli.ts:24` does. Each route also requires the caller `tournament` (`service.require(value, ["tournament"])`; a 403 for anyone else).
- **Scope by tournament id:** nothing outside the scope is touched. The Demo Game Cup and every other tournament survive; the tests prove it per module.
- **Refuse the wrong tournament:** the cleanup refuses a tournament that is the event's default (`is_default`) or whose name does not start with `Test Cup` (H1 names it `Test Cup <run id>`), with `refused: <id> is not a Test Cup`.
- **Idempotent:** every step is safe to rerun; a second cleanup removes 0 rows and reports `clean`.
- **Kept by design, not counted** (the issue's list, plus the rows marked ⊕ that this plan adds, see Q1): tenants audit rows; events in the Valkey streams until trimmed; Discord messages, DMs and phone pushes already sent; ⊕ agenda's session tombstones (`agenda_sessions.removed = true`); ⊕ the cleanup's own ledger row; ⊕ idempotency rows of real (non-`sim-`) people, which expire in 24 h; ⊕ real people's in-game names.
- Contracts: each module's contract gains a short "Dev only: test-run cleanup" section and the two paths in its `*.openapi.yaml` where that file lists internal paths. Additive, so it ships in this PR ([0029](../decisions/0029-additive-contracts-ship-with-consumers.md)). The scope shape is defined once, in `contracts/tournament.md`, and linked from the others.
- Migrations: additive only (one new table, one new column, DELETE grants). No drop, no rename.
- Names: `lanstage` prefix rules (ADR 0017); no event names; comments say why; files ≤ ~400 lines.
- Risk: **high** (deletes personal data across modules; dev only). One package, one PR, about 3,500–4,500 changed lines with tests.

## The scope and the endpoints

The tournament builds one `TestScope`; each module receives it whole and uses the fields it knows:

```ts
type TestScope = {
  tournament_id: string;
  session_ids: string[];
  run_ids: string[];            // matches runs, from tournament_sessions.run_id
  match_ids: string[];          // tournament_matches.id
  user_ids: string[];           // every person in the run (registrations, interests, join requests, points, finalists)
  sim_user_ids: string[];       // the user_ids that start with "sim-": made for the run, so all their data goes
  event_ids: string[];          // envelope ids of the run's tournament events (t:<tenant>:events:tournament)
  agenda_event_ids: string[];   // envelope ids of agenda events about the run's items (t:<tenant>:events:agenda)
  agenda_item_ids: string[];    // data.item.id of those agenda events
  art_urls: string[];           // tournament_sessions.game_art_url, non-null
  room_channel_ids: string[];   // the Discord channels of the run's rooms (matches' run reads)
  override_ids: string[];       // filled by moments' cleanup answer, passed on to screen
};
```

- `POST /internal/<module>/dev/cleanup?tenant_id=` with the scope → `200 {"removed": {"<table or key>": <n>, …}}` (only non-zero counts), plus module extras where named below.
- `POST /internal/<module>/dev/residue?tenant_id=` with the scope → `200 {"left": {"<table or key>": <n>, …}}`; empty means clean.
- An event belongs to the run when its `data`, as JSON, names the tournament id or a session id (ids are random tokens, so a substring match is exact enough). The tournament reads both streams with `XRANGE` in pages of 1,000 from `0`.

## Review Focus
1. **A finished session:** the module refuses to remove it today (`routes-sessions.ts:143-144`, `session_started`) and matches refuses to cancel a settled run (409 `run_settled`). The cleanup must remove it anyway, without cancelling a settled run, and still send `tournament.session.removed`.
2. **A restart after the cleanup:** agenda replays the tournament stream from `0` (`agenda/main.py:87`) and screen replays agenda from `0`. Their tombstones and the `removed` events must stay, or the items come back.
3. **The champion replay:** a live `champion_replay` run plays rounds at +10 and +30 min with the deleted winner's name; it must be ended before its rows go, through `endRun`, so no round is on air afterwards.
4. **Shared art:** the Demo Game Cup may use the same game art; screen's art bytes key is shared by hash and must stay while another cover key points at it.
5. **A crash halfway:** after the tournament's rows are gone, a rerun still knows the scope (the ledger) and finishes the other modules; files never release their storage twice.

---

### Task 1: The tournament's scope, ledger and CLI (the orchestrator's skeleton)

**Files:**
- Create: `modules/tournament/migrations/006_test_cleanup.sql` — table `tournament_test_cleanups (tenant_id, tournament_id, scope jsonb, files jsonb, started_at, finished_at, PRIMARY KEY (tenant_id, tournament_id))`, RLS like 003, grants S/I/U/D to `lanstage_tournament_app`.
- Create: `modules/tournament/src/test-cleanup/scope.ts`, `modules/tournament/src/test-cleanup/run.ts`, `modules/tournament/src/test-cleanup/clients.ts`, `modules/tournament/src/test-cleanup-cli.ts`.
- Test: `modules/tournament/test/test-cleanup-scope.test.ts`, `modules/tournament/test/test-cleanup-run.test.ts`.

**Interfaces:**
- Produces: `gatherScope(deps, tournamentId): Promise<TestScope>` (reads tables and the two streams); `cleanTestRun(deps: CleanupDeps, tenant: string, tournamentId: string): Promise<CleanupReport>` with `CleanupReport = { removed: Record<string, Record<string, number>>; left: Record<string, Record<string, number>>; clean: boolean }`; `formatReport(r): string` → `clean` or one `<module>.<name>: <n>` line per left count; `ModuleCleaner = { cleanup(tenant, scope): Promise<{removed; override_ids?}>; residue(tenant, scope): Promise<{left}> }` and `moduleCleaner(module, baseUrl, service)` in `clients.ts` (signed with `service.headers(module)`, 30 s timeout; a non-200 throws `cleanup_failed: <module> <status> <code>`).
- H1 imports `cleanTestRun` and `formatReport`.

- [ ] **Step 1: Failing tests.** In `test-cleanup-scope.test.ts` (real `_test` DB, as `dev-seed.test.ts`): seed the Demo Game Cup and a `Test Cup t1` with one session per phase (setup, registration open, running, finished, cancelled), registrations of `sim-t1-1`, `sim-t1-2` and one real user `u_po`, a match, a photo, a screen; publish two tournament events naming a Test Cup session and one naming a Demo Cup session to a test Valkey stream (skip-free: the tests need `LANSTAGE_VALKEY_URL` like the other bus tests). Assert `gatherScope` returns exactly the Test Cup's session, run, match and user ids, `sim_user_ids = ["sim-t1-1","sim-t1-2"]`, the two event ids and not the third. In `test-cleanup-run.test.ts` with fake `ModuleCleaner`s: `cleanTestRun` refuses the Demo Game Cup (`is_default`) and a tournament named `Spring Cup`; it calls the modules in the order moments → agenda → notify → screen → bot → matches, passes moments' `override_ids` on to screen, writes the ledger before the first call, and on a rerun after the tournament row is gone uses the ledger's scope; with all fakes answering `left: {}` the report is `clean` and the ledger has `finished_at`. A fake that throws leaves `finished_at` null and the report names the module.
- [ ] **Step 2:** Run `npx vitest run test/test-cleanup-scope.test.ts test/test-cleanup-run.test.ts` → FAIL (modules missing).
- [ ] **Step 3: Implement.** `gatherScope` unions the ledger's scope with what the tables still hold (so a rerun only grows the scope). The CLI: `node dist/test-cleanup-cli.js <tournament id> [--tenant <id>]` (default the demo tenant, as the dev seed), refuses outside dev, prints `formatReport`, exits 1 unless clean. Module base URLs come from the same env/config the existing clients use (`matches-client.ts`); add the missing ones to `deploy/compose.yml`'s tournament environment only if the module has no such URL yet.
- [ ] **Step 4:** Rerun → PASS. Commit `feat(tournament): the test-run cleanup's scope, ledger and CLI (dev only)`.

### Task 2: The tournament's own removal

**Files:**
- Create: `modules/tournament/src/test-cleanup/own.ts`.
- Modify: `modules/tournament/src/dev-seed.ts` only to share `removeSessions` (move it to `own.ts` or export it; no behaviour change for the seed).
- Test: `modules/tournament/test/test-cleanup-own.test.ts`.

**Interfaces:**
- Produces: `removeRunFiles(deps, scope): Promise<number>`; `removeRunSessions(deps, scope): Promise<number>`; `deleteRunRows(deps, scope): Promise<Record<string, number>>`; `ownResidue(deps, scope): Promise<Record<string, number>>`. `cleanTestRun` calls files and sessions first (so the events reach agenda before agenda's cleanup), then the modules, then `deleteRunRows`, then every residue.

- [ ] **Step 1: Failing tests** (real DB, fake matches client):
  - every session of the Test Cup is gone, **the finished one too**; `cancel` was called for the setup and running sessions' runs and not for the finished or already cancelled ones; one `tournament.session.removed` `{session_id, actor_user_id: null}` per session is in the outbox;
  - each photo and screen file is removed through `deps.files.remove` and its bytes released once through `releaseHeld`; a second `removeRunFiles` releases nothing;
  - `deleteRunRows` removes the run's history (`tournament_history WHERE tournament_id`), readings (`tournament_reads` of the run's screens), finalists, the sim people's in-game names, seen rows and idempotency rows (`caller` = `user:<sim id>`), then the Test Cup row (its children cascade);
  - the Demo Game Cup's sessions, history, photos, files and `u_po`'s in-game name are untouched; `ownResidue` answers `{}`; a second run of all three answers 0.
- [ ] **Step 2:** Run `npx vitest run test/test-cleanup-own.test.ts` → FAIL.
- [ ] **Step 3: Implement.** `removeRunSessions` follows the module's own remove (`routes-sessions.ts:135-163`) without the `lockedNow` refusal: `cancelRun` only when the run is not settled and not cancelled (a `run_settled` 409 counts as done), `DELETE`, the outbox event, then `flush`. Files: per file, one transaction deletes the row and removes the file; `releaseHeld` runs after the commit, so a crash leaks a reservation (over-counts) rather than releasing twice. The art copy H7 (#1039) adds goes the same way if that issue is merged first; otherwise `Follow-up:`.
- [ ] **Step 4:** PASS. Commit `feat(tournament): the test-run cleanup removes finished sessions, files and the Test Cup (dev only)`.

### Task 3: matches

**Files:** Create `modules/matches/src/routes-dev-cleanup.ts`; modify `modules/matches/src/app.ts` (register when dev); test `modules/matches/test/dev-cleanup.test.ts`; contract `contracts/matches.md` (+ openapi).

- [ ] **Step 1: Failing tests:** outside dev the paths are 404; a caller other than `tournament` gets 403; cleanup deletes the runs `WHERE owner_module = 'tournament' AND owner_id = ANY(session_ids)` (entrants, teams, members, keep-apart, rounds, matches, games, steps, requests, rooms, rosters, screenshots cascade), unsent outbox rows whose event names a run id, idempotency rows whose key names a scope id or whose caller is `user:<sim id>`; another session's run (the Demo Game Cup's) and its rows survive; residue `{}`; a second cleanup removes 0.
- [ ] **Step 2–4:** FAIL → implement → PASS. Done runs no longer skew later balanced teams: add one assertion that the strengths query (the one `matches.md` § Tenancy names) no longer sees the deleted run. Commit `feat(matches): dev-only cleanup and residue of a test run`.

### Task 4: moments

**Files:** Create `modules/moments/migrations/011_history_story_run.sql` (`ALTER TABLE moments_history ADD COLUMN story_run_id text`); modify `modules/moments/src/story/round.ts` `history()` and `modules/moments/src/store.ts` `writeHistory` to write it; create `modules/moments/src/dev-cleanup.ts`; modify `modules/moments/src/app.ts`; test `modules/moments/test/dev-cleanup.test.ts`; contract `contracts/moments.md`.

Why the column: a story's history rows name only the story, so without it the rows of the Test Cup's `champion_replay` cannot be told from the Demo Game Cup's.

- [ ] **Step 1: Failing tests:** gates as Task 3; a live `champion_replay` run with `source = match:<id>` is ended with reason `cancelled` through `endRun` (no live round afterwards) **before** its rows go; story runs with `source` `session:<id>`, `match:<id>` or `round:<session id>:<n>` are deleted; moments whose `source.ref` is a session or match id, or whose `binding.ref` is a session id, are ended through the engine's own end path (`air.ts` `withdraw`), so Screen's claims are released, then deleted with their overrides and placements, and their ids answered as `override_ids`; history rows of those moments and of those story runs; `moments_sources` rows `session`/`match` by ref, and the `leaderboard` row only when its data names the Test Cup; story marks whose key names a scope id; Valkey `t:<tenant>:moments:claim:<event id>` for each scope event id. The Demo Game Cup's runs, moments, sources and the leaderboard row of another tournament survive; residue `{}`; a second cleanup removes 0.
- [ ] **Step 2–4:** FAIL → implement → PASS. Commit `feat(moments): dev-only cleanup of a test run, live story runs ended first`.

### Task 5: screen

**Files:** Create `modules/screen/src/dev-cleanup.ts`; modify `modules/screen/src/app.ts` (inside the internal plugin, when dev); test `modules/screen/test/dev-cleanup.test.ts`; contract `contracts/screen.md`.

- [ ] **Step 1: Failing tests:** gates; for each art URL, the `cover:<sha256(path)>` key goes, and its `bytes:<id>` key only when no other `cover:*` key of the tenant holds the same id (a Demo Game Cup cover with the same art keeps its bytes); `screen_agenda_items` of the scope's agenda item ids and `screen_claims` of the scope's override ids go; residue counts those keys and rows; a second cleanup removes 0.
- [ ] **Step 2–4:** FAIL → implement (the hash and key helpers from `src/stage/art.ts`, not a copy) → PASS. Commit `feat(screen): dev-only cleanup of a test run's art cache and copies`.

### Task 6: agenda

**Files:** Create `modules/agenda/migrations/008_dev_cleanup_grants.sql` (`GRANT DELETE ON agenda_changes, agenda_reminders_fired, agenda_last_post TO lanstage_agenda_app`, see Q2); create `modules/agenda/src/lanstage_agenda/dev_cleanup.py`; modify `modules/agenda/src/lanstage_agenda/app.py` (private routes, when dev); test `modules/agenda/tests/test_dev_cleanup.py`; contract `contracts/agenda.md` (+ openapi).

- [ ] **Step 1: Failing tests:** gates (404 outside dev, 403 for a caller other than `tournament`); the items `WHERE tournament_id = $1 OR tournament_session_id = ANY($2)` (timers cascade) go, and so do the changes, reminders fired and undo steps of those items and of `agenda_item_ids`, and `agenda_last_post` when its `data` names a scope item; for each session id a tombstone `agenda_sessions(removed = true)` stays or is made, and replaying a `tournament.session.added` for it afterwards (`mirror.py`) makes no item; the Demo Game Cup's items and changes survive; residue `{}` (tombstones not counted); a second cleanup removes 0.
- [ ] **Step 2:** `pytest tests/test_dev_cleanup.py` → FAIL. **Step 3:** implement. **Step 4:** PASS. Commit `feat(agenda): dev-only cleanup of a test run's items, log and reminders`.

### Task 7: notify

**Files:** Create `modules/notify/src/lanstage_notify/dev_cleanup.py`; modify `modules/notify/src/lanstage_notify/app.py`; test `modules/notify/tests/test_dev_cleanup.py`; contract `contracts/notify.md` (+ openapi).

- [ ] **Step 1: Failing tests:** gates; notifications whose `source_event_id` is a scope event id go, for every recipient and the event-wide ones (deliveries cascade), and dedupe keys `tournament\x1f<event id>` and `tournament\x1f<event id>\x1f…`; for each sim user everything `me.delete` removes (deliveries, notifications, subscriptions, people, follows, check-ins), by calling that code, not a copy; `u_po`'s notifications from other events and the Demo Game Cup's survive; residue `{}`; a second cleanup removes 0.
- [ ] **Step 2–4:** FAIL → implement → PASS. Commit `feat(notify): dev-only cleanup of a test run's notifications`.

### Task 8: bot

**Files:** Create `modules/bot/src/lanstage_bot/dev_cleanup.py`; modify `modules/bot/src/lanstage_bot/app.py`; test `modules/bot/tests/test_dev_cleanup.py` (the fake Discord of `tests/match_world.py`); contract `contracts/bot.md` (+ openapi).

- [ ] **Step 1: Failing tests:** gates; for each run id, `match_rooms.remove(d, tenant, rest, run_id, None)` deletes the rooms left in Discord (Unknown Channel counts as gone) and their rows, then `RoomWatch.removed`; the fields of `bot:live:<tenant>:match_voice` whose channel is one of those rooms or of `room_channel_ids` go; `bot_posts` of kind `run_of_show` whose key is an agenda event id of the scope go (the Discord messages stay, kept by design); when this container cannot reach Discord for the event the answer is 503 `discord_unavailable` and nothing is deleted, so a rerun can finish; another run's rooms survive; residue `{}`; a second cleanup removes 0.
- [ ] **Step 2–4:** FAIL → implement → PASS. Commit `feat(bot): dev-only cleanup of a test run's rooms, posts and voice state`.

### Task 9: End to end, contracts and checks

**Files:** `modules/tournament/ci/stack-smoke.sh`; `contracts/tournament.md` (the scope, the CLI, the order, kept by design); `docs/operations/dev-server.md` (one paragraph: how to run it).

- [ ] **Step 1: Stack smoke** (the CI stack runs `LANSTAGE_VERSION=dev`): as the CI crew, create `Test Cup smoke` with a session and one sign-up, run `docker compose exec -T tournament node dist/test-cleanup-cli.js <id>` → prints `clean`; run it again → `clean` with nothing removed; the Demo Game Cup still answers `GET /api/tournament/tournaments`. A tournament named otherwise is refused (exit 1).
- [ ] **Step 2: Checks:** `scripts/check-module` for tournament, matches, moments, screen, agenda, notify, bot; `scripts/check-naming`, `scripts/check-tenancy`, `scripts/check-file-size`. All pass.
- [ ] **Step 3:** Commit `docs(tournament): the test-run cleanup in the contracts and the dev-server guide`. The code PR's body (AGENTS.md, PR body) has the issue's closing line, `Risk: high`, the kept-by-design list, and as `Verification run:` the stack smoke; the lead's run on the dev server (a run with sessions in every phase, `clean`, then a no-op second call) follows once H1 (#1041) can drive it.

## Questions for the maintainer (each with the plan's recommendation; the plan follows it unless told otherwise)
- **Q1, kept by design:** the issue's list does not name four things this plan keeps. (a) agenda's session tombstones: without them a restart replays `tournament.session.added` from the stream and brings the items back; (b) the ledger row (the scope, so a rerun after a crash finishes); (c) real people's idempotency rows, which name no tournament and expire in 24 h; (d) real people's in-game names, which belong to the person and serve other tournaments. **Recommend:** keep all four, not counted by the residue check.
- **Q2, agenda's grants:** the app role cannot delete `agenda_changes`, `agenda_reminders_fired` or `agenda_last_post` today. A plain `GRANT DELETE` applies on every server, guarded only by the dev-only route. The other choice, a `SECURITY DEFINER` function, widens the same right with more code. **Recommend:** the plain grant, with a comment saying why.
- **Q3, the name guard:** refuse any tournament whose name does not start with `Test Cup`, and the event's default tournament. **Recommend:** yes; it is what keeps the Demo Game Cup safe from a mistyped id.
- **Q4, one PR:** about 4,000 lines over seven modules, one high-risk package, one accept. **Recommend:** one PR; splitting by module would need the same accept seven times and none works alone.
