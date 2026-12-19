# Plan: issue #1041 — dev-only test-run command: build, drive and clean a test tournament on demand (test harness H1)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans, task by task, test first. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** one dev-only command starts a one-hour test slot: a fresh `Test Cup <run id>` with simulated players (and the PO's own account) that a simulator drives through the real routes for scenario S1, S2, S3 or S4. Every phase reaches the screens, the crew pages and the hub. `status`, `next`, `pause` and `resume` steer it, and `cleanup` ends it with `clean`.

**Architecture:** the CLI (`node dist/test-run-cli.js`) only writes and reads one row per run in a new tournament table. The **driver** runs inside the tournament container's own process, as a dev-only interval beside the scheduler (`main.ts`). Each tick takes the active run's row `FOR UPDATE SKIP LOCKED`, does the scenario's due steps and saves where it stands, so the run outlives the `docker compose exec`, a restart, or a second replica. Every step acts as a person through the real HTTP routes: a simulated player or the Test crew holds a session minted by admin's dev sign-in (#1035), and the PO plays with their own account. The only direct writes are to the tournament's own rows: the run table, and the backdating of S2/S3's finished sessions. `cleanup` calls #1034's `cleanTestRun` and #1035's revoke.

**Tech stack:** TypeScript (Fastify, `@lanstage/kit`, `pg`, `sharp` through `sim-shot.ts`), vitest against the `_test` Postgres and Valkey like `test-cleanup-*.test.ts`.

**Spec:** [issue #1041](https://github.com/Tammilanit/canccuplatform-next/issues/1041) and the PO's "Tournament test playbook" §H1 (PO OK 2026-12-09). The playbook is not in the repo, so its timelines are written out below (Scenarios) for the PO to confirm (Q2). Builds on H2 #1035 (`contracts/admin.md`, Dev only: sign-in for dev tools), H5 #1034 (`contracts/tournament.md`, Dev only: the test-run cleanup) and H3 #1040 (`src/sim-shot.ts`, Dev only: readable test screenshots). It uses #1036, #1037, #1038 and #1039, all merged.

## The lead's answers (plan OK, 2026-12-09)
Q1, Q3, Q4, Q5 and Q6: as recommended. Q2: the playbook's own timelines win over the plan's reading of them. In S1, the PO makes the Warm-up at +2 (start +25, close +20) and the 2v2 at +5 (start +45, close +38). The simulator signs up 7 to the Warm-up and 13 to the 2v2 over +5…+12. Double elimination is picked on the 2v2's edit page at +12. S2's watched pause (+10…+15) and S3's tie-break (+10), then finalists (+12), are steps the driver holds for the PO under `--crew me`. `--me` replaces the playbook's `--po-player`. There is no quiet mode: `start --scenario S3` refuses while another final is open, with the hint to cancel the demo cup's final by hand. The plan's sign-up behaviour (one leaves, one late, one no-show, one unreadable shot and one stranger shot per session) stays. The times live in `src/test-run/scenarios.ts`, and the deviations from this plan are listed under the PR's `Decisions made:`.

## Global constraints
- **Dev only:** the CLI throws `Refused` before it connects unless `loadConfig().version === "dev"` (as `test-cleanup-cli.ts` does), and `main.ts` starts the driver only in dev. On any other server the run table stays empty and nothing reads it.
- **Never the Demo Game Cup:** every session a run makes lives in its own new tournament, `Test Cup <run id>` (`is_default` false; #1034's cleanup accepts only that name). The demo content runs alongside untouched. The tests check the Demo Game Cup's sessions, standings and the seed's mark (`demo_key`) after every scenario's start, steps and cleanup.
- **One run at a time:** `start` refuses while a run is anything but `cleaned`, with `refused: run <id> (Test Cup <id>) is <state>: cleanup first`. A partial unique index enforces it, so two `start` calls at once cannot both win.
- **Fresh every run:** run id: 6 random lower-case letters and digits (admin's `run` allows 1–24). Simulated users are `sim-<run>-<n>`, n = 1…15. In-game names are fresh per run: a fixed word list plus two letters of the run id, so a name never matches an earlier run's remembered link. Every write carries a random `Idempotency-Key`.
- **The Test Cup's timings** (set on the Test Cup's `settings`, not the event): `lobby_minutes: 5`, `last_call_minutes: 5`, `final_size: 4`. The points stay the default.
- **Through the real routes:** players and the crew call the module APIs over HTTP as a browser would: the tournament's own API, matches' crew API, and the score-screen upload with H3's drawn shots. They send the minted `lanstage_session` cookie, `Host` set to the event's hostname, and `X-Forwarded-For` set to an address the event's admin access allows (as the crew pages pass `forwardedFor`). Nothing writes another module's data.
- **Speed:** `normal` follows the timelines below. `fast` divides every wait and every session time offset by 6, with no wait under 15 s. The scheduler still ticks on the minute, so `fast` times are rounded up to whole minutes.
- **Contracts:** `contracts/tournament.md` gains a "Dev only: the test run" section (the command, the run's states, what the simulator does). It adds no HTTP route, so the OpenAPI files are unchanged. Additive ([0029](../decisions/0029-additive-contracts-ship-with-consumers.md)).
- **Migration:** additive only: one new table.
- Names use the `lanstage` prefix rules (ADR 0017). No event names. Comments say why. Files stay at ~400 lines or less, which is why the work is split into the `src/test-run/` files below.
- **Risk: high** (dev routes that create and delete personal data across modules). One package, one PR, about 3,000–4,000 changed lines with tests.

## The command
`docker compose -f deploy/compose.yml exec -T tournament node dist/test-run-cli.js <command> [--tenant <id>]` (the demo event by default):

| Command | Does | Prints |
|---|---|---|
| `start --scenario S1\|S2\|S3\|S4 [--phase <p>] [--crew me\|sim] [--me <user id>] [--speed normal\|fast]` | Refuses as above. Mints the people, makes the Test Cup, runs the scenario's **set-up** (below) in the foreground and saves the run as `running`. `--crew` defaults to `me`. `--me` is required unless `--crew sim`; `--phase` is required for S4 and refused otherwise. | the run id, the Test Cup id, then the links, each on the event's hostname: `/tournament/crew?t=<id>`, `/tournament/crew/new?t=<id>`, `/tournament/crew/standings?t=<id>`, `/tournament/` (the hub), `/notify/play` |
| `status` | Reads only. | run id, scenario, state, speed, crew; the Test Cup's sessions with their status; `screen: <kind> · <session name>`, as `GET /internal/tournament/screen` answers it now (`screenFeed`, in process); `seen:` the screen phases seen so far; `next: <step> at <time> — <who acts: you \| the simulator>`; the last 5 lines of the run's log |
| `next` | Does the next crew step now, as the simulator would, even with `--crew me`. | the step and its answer |
| `pause` / `resume` | Stops or restarts the driver. On resume, a paused run's due times move by the time it was paused. | the new state |
| `cleanup` | Sets `cleaning` (the driver stops). Then #1034's `cleanTestRun` on the Test Cup, then admin's `POST /internal/admin/dev/runs/<run>/revoke`, then the state `cleaned` only when both are clean. Rerunnable. | #1034's `formatReport`, plus `admin: <n> sessions ended`. It ends with `clean`, or exits 1 |

States: `running` → `paused` ↔ `running` → `done` (the scenario's last step) → `cleaning` → `cleaned`. `cleanup` works from any state; it takes the run that is not `cleaned`, or `--run <id>` names one.

## The people
- **15 simulated players** `sim-<run>-1…15`, each minted with role `player` (`POST /internal/admin/dev/sessions`, the tournament's service identity). The answer's session value is kept in the run row, as the session is a dev secret of a dev run, and goes with it at cleanup.
- **The crew:** `--crew sim` mints `test-crew` with role `lead` (the lead confirms finalists and sets the Test Cup up). `--crew me` mints no crew; the PO uses their own account and rights (Q5). `next` still needs a crew session, so `--crew me` mints `test-crew` too, used only by `next`.
- **The PO** (`--me <user id>`): minted as `existing_user` for the run. The simulator uses that session only for the set-up's sign-ups (S2, S3: the PO in a team, the PO's points in the past sessions); afterwards the PO plays on their own phone. If the PO does not upload at their match within its match minutes, a teammate's (or in solo, the crew's) upload stands in, so the run never stalls (as #1031 asked).
- **Behaviour within a session's sign-up window** (S1 and S4; S2 and S3 sign everyone up in the set-up): 12 sign up spread evenly over the first two thirds of the window. 1 joins and then leaves ("I can't make it") before the close. 1 is late: an ask-to-join after the close, which the crew accepts. 1 is a no-show: signed up, never in a screenshot, so the crew scores them `no_show`. At each match the players' uploads come in at a random time within its match minutes, one per side (both sides in a 2v2). One shot per session is drawn unreadable (`readingOf` with no reading) and one carries a `stranger` name, for the crew to settle.

## Scenarios (normal speed; minutes from `start`, t0)
Every crew step below is the simulator's with `--crew sim`. With `--crew me` it waits for the PO; `status` names it as theirs, and `next` takes it.

- **S1** — set-up: an empty Test Cup and the 15 people, not signed up. The crew makes a **Warm-up** (Demo Game, `one_match`, starts t0+20, sign-up open at once, closes t0+15) and a **2v2** (Demo Arena, `team_best_of_n` team size 2, `double_elimination`, best of 1, final best of 1, `match_minutes` 5, starts t0+40, closes t0+35). With `--crew me` the PO makes both on `/tournament/crew/new?t=<id>`, and the driver waits for each by its mode until t0+15 (then `status` says so). Then: sign-ups as above in each window; the last call and the lobby come by the schedule; the crew takes the roster, makes teams (2v2), announces, locks; the players upload; the crew settles and presses Score ready. Ends with both sessions finished, about t0+58.
- **S2** — set-up: the Warm-up (as S1, all 15 + the PO) played through at once with the crew settling it, then **backdated**: its times moved to end at t0−30 and its `reveal.at` to t0−25, so the screens are past its reveal. A 2v2 (as S1 but starting t0+2, final best of 1) with the 15 + the PO signed up, sign-up closed, 8 teams made with the PO on one, announced and locked: round 1 is ready. Then: the bracket is played, round by round. Each match's sides upload within 5 minutes and the crew settles each match as its shots arrive. The PO's match waits for the PO as above. Ends at the bracket's champion, about t0+50.
- **S3** — set-up: a Warm-up and a 2v2 played through and backdated (to end at t0−90 and t0−30), with placements chosen so that the standings have **the PO in the top 4** and a **tie on points between 4th and 5th**. The **Final** (Demo Racer, `solo_rounds`, 3 rounds, `is_final`) starts t0+30, and the Test Cup's `final_size` is 4. Then: the race shows; at t0+10 the crew breaks the tie (`PUT …/tie-break`) and confirms the 4 finalists (the PO among them); the finalists show; at t0+30 the final runs: 3 rounds of 5 minutes, each round's shots from the 3 simulated finalists (and the PO's own, or a stand-in); Score ready; the champion shows for its hour, and the run is `done` at about t0+50.
- **S4 `--phase <p>`** — a tiny session driven straight to `p` and held there 3 min, then on to its end. `last_call`, `lobby`: a solo `one_match` of 4 people, with times set so the phase starts within a minute. `teams`, `called`, `live`, `scoring`, `reveal`: a 2v2 `one_match` of 4 people, played up to the phase's step. `race`, `finalists`, `champion`: one finished `one_match` (backdated) and a Final of 4: `race` before the finalists are confirmed, `finalists` after, `champion` once the final is scored. The driver holds a phase by not taking the step after it. A phase the clock ends (the reveal's 5 minutes) shows as long as it lasts.

**The set-up's "played through at once"** is one function for S2, S3 and S4. It uses the same routes as the scenario steps, with no waits. Where the schedule would act, it presses the crew's button instead: `registration/close`, and the lobby as the scheduler opens it (matches' `POST …/lobby` through `deps.matches`, as `schedule.ts` does). Backdating is a dev-only `UPDATE` of the session's own `starts_at`, `ends_at`, `registration_*` and `reveal.at`, with `tournament.session.changed` so the agenda follows. Matches keeps no clock (matches.md, Delay), so nothing there needs to move.

## Review Focus
1. **The demo content beside a run:** the Demo Game Cup's hourly reseed (#1053) and its screens keep working while a Test Cup runs, and the screens' phase choice still ranks both cups' phases by the contract's order. The Task 7 test runs `seedDemoCup` during a run and checks neither cup changed the other.
2. **A restart mid-slot:** the tournament container restarts (a dev redeploy) while a run is `running`. The driver resumes from the saved step on the next tick without doing a step twice, because each step's key is saved with the step and the routes are idempotent.
3. **A crew step that fails:** a 409 (`step_out_of_order`, `step_done`, `session_locked`), because the PO took the step by hand on the crew page. The driver reads the run's steps before acting and treats a step already done as done. Any other failure is logged to the run and retried on the next tick, at most 5 times, and then the run is `paused` with the error in `status`.
4. **The PO never acts:** a `--crew me` run whose PO is away must not stall forever. `status` names who acts, and `next` moves it. A PO upload missing past the match minutes is covered by the stand-in.
5. **Cleanup in the middle:** `cleanup` while the driver is mid-tick waits for that tick's row lock, so no step runs after the cleanup started. A second `cleanup` prints `clean`.

---

### Task 1: The run table and its store

**Files:**
- Create: `modules/tournament/migrations/008_test_runs.sql`: `tournament_test_runs (tenant_id, id text, tournament_id text, scenario text, phase text, crew text, me text, speed text, state text, step int, step_fails int, next_requested boolean, error text, next_at timestamptz, paused_at timestamptz, seen text[], people jsonb, log jsonb, created_at timestamptz, PRIMARY KEY (tenant_id, id))`; a partial unique index on `(tenant_id) WHERE state <> 'cleaned'`; RLS and grants like `006_test_cleanup.sql`.
- Create: `modules/tournament/src/test-run/store.ts`.
- Test: `modules/tournament/test/test-run-store.test.ts`.

**Interfaces:**
- Produces: `type RunState = "running" | "paused" | "done" | "cleaning" | "cleaned"`; `interface TestRun { id; tournament_id; scenario: "S1"|"S2"|"S3"|"S4"; phase: string|null; crew: "me"|"sim"; me: string|null; speed: "normal"|"fast"; state: RunState; step: number; next_at: Date|null; seen: string[]; people: RunPeople; log: string[] }`; `RunPeople = { sims: {user_id: string; session: string; game_name: string}[]; crew: string|null; me: string|null }`; `insertRun(c, run)` (throws `Refused` on the unique index); `activeRun(c)`; `lockDueRun(c, now)` (`FOR UPDATE SKIP LOCKED`, state `running`, `next_at <= now`); `saveRun(c, patch)`; `logLine(c, id, line)` (keeps the last 50).

- [ ] **Step 1: Failing tests:** insert one run, and a second insert is refused while the first is `running`, `paused`, `done` or `cleaning`, and allowed once it is `cleaned`; `lockDueRun` from two clients at once hands the row to one; `pause` → `resume` moves `next_at` by the paused time; the log keeps 50 lines.
- [ ] **Step 2:** `npx vitest run test/test-run-store.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS. Commit `feat(tournament): the test run's table and store (dev only)`.

### Task 2: People and the HTTP actor

**Files:**
- Create: `modules/tournament/src/test-run/actor.ts` (calls as a person), `modules/tournament/src/test-run/people.ts` (minting, in-game names).
- Test: `modules/tournament/test/test-run-people.test.ts`.

**Interfaces:**
- Produces: `interface Actor { call(method, path: string, body?: unknown, o?: {key?: string; raw?: Buffer; type?: string}): Promise<{status: number; body: any}> }`; `actorFor(base: Record<"tournament"|"matches", string>, host: string, forwardedFor: string, session: string): Actor` (the path's `/api/<module>/` prefix picks the base URL; the module's internal URL as the Caddy route strips it). `mintPeople(admin: AdminDev, run: string, o: {crew: "me"|"sim"; me: string|null}): Promise<RunPeople>`; `interface AdminDev { mint(body): Promise<{session: string; user: {...}}>; revoke(run): Promise<string[]> }` and `httpAdminDev(url, service)` (the internal paths of `contracts/admin.md`, 30 s timeout, non-2xx throws `admin_dev_failed: <status> <code>`). `inGameName(run: string, n: number): string`.
- [ ] **Step 1: Failing tests:** against a fake `AdminDev`, `mintPeople` mints `sim-<run>-1…15` as `player`, `test-crew` as `lead` (both crew modes, per The people), and the PO as `existing_user` only with `--me`; names are unique within a run and differ between two run ids; `actorFor` sends the cookie, `Host`, `X-Forwarded-For` and a fresh `Idempotency-Key` on writes, checked against a local HTTP server.
- [ ] **Step 2–4:** FAIL → implement → PASS. Commit `feat(tournament): the test run's people and the actor that calls as them (dev only)`.

### Task 3: Player and crew actions

**Files:**
- Create: `modules/tournament/src/test-run/play.ts` (the player's: sign up, leave, ask to join, upload a drawn shot), `modules/tournament/src/test-run/crew.ts` (the crew's: make a session, close sign-up, accept a join request, the run's steps, the bracket match's steps, the scoring sheet's decisions and Score ready, tie-break, finalists).
- Test: `modules/tournament/test/test-run-actions.test.ts`.

**Interfaces:**
- Consumes: `Actor`; `sendSimShot` with `readingOf` from `sim-shot.ts` (it draws, uploads, fetches the stored copy and registers it, H3).
- Produces: one function per action, each `(a: Actor, …ids) => Promise<void>`, named by the route it uses: `signUp`, `leave`, `askToJoin`, `uploadShot(a, deps, session, match, sides, o)`, `makeSession(a, tournament, body)`, `closeSignUp`, `acceptJoin`, `takeStep(a, run, step)` (reads the run first and returns quietly when the step is already done or not needed), `takeMatchStep(a, run, match, step)`, `settle(a, session, match, o: {noShows: string[]; links: Record<string,string>})` (`PUT …/scoring`, then `POST …/scoring/ready`), `breakTie`, `confirmFinalists`. They call the same routes the crew pages call (`pages/timeline-views.ts`, `pages/scoring.ts`, `pages/standings.ts`), not their HTML forms.
- [ ] **Step 1: Failing tests** with the module's app (`buildApp` with the fake matches of `test/fake-matches.ts`) behind a real listening port, and sessions faked through the kit's test admin: a sim's `signUp` makes a registration; `leave` after the close marks `cant_make_it`; `uploadShot` stores a screen that the dev reader answers with the drawn reading; `takeStep` on a done step makes no call that writes; `settle` with a no-show finishes a `one_match` session with that person `no_show`.
- [ ] **Step 2–4:** FAIL → implement → PASS. Commit `feat(tournament): the test run's player and crew actions through the real routes (dev only)`.

### Task 4: Scenarios as data, and the set-up

**Files:**
- Create: `modules/tournament/src/test-run/scenarios.ts` (S1–S4's timelines as lists of steps), `modules/tournament/src/test-run/setup.ts` (the Test Cup, played through at once, backdate).
- Test: `modules/tournament/test/test-run-scenarios.test.ts`.

**Interfaces:**
- Produces: `interface Step { at: number /* minutes from t0, normal speed */; who: "crew"|"players"|"me"; name: string; run(ctx: StepCtx): Promise<"done"|"wait"> }`, where `"wait"` means "try again next tick" (waiting for the PO, for a phase, or for a session the PO makes). `scenario(name, phase): Step[]`. `scale(minutes, speed): number` (÷ 6 for fast, at least 0.25). `makeTestCup(a: Actor, run: string): Promise<string>` (`POST /api/tournament/tournaments`, `Test Cup <run>`, the settings of Global constraints). `playThrough(ctx, sessionId, placements)`. `backdate(c, sessionId, endsAt: Date, revealAt: Date)`.
- [ ] **Step 1: Failing tests:** each scenario's steps are sorted by `at` and fit in 60 min; `scale` for fast; `makeTestCup` makes a non-default `Test Cup <run>` with `lobby_minutes 5`, `last_call_minutes 5`, `final_size 4`. After S2's set-up (fake matches), the Warm-up is `finished` with `reveal.at` before now−5 min, the 2v2 has 16 players in 8 teams with the PO in one, and its run is locked. After S3's set-up, the standings route shows the PO in the top 4 and equal points at ranks 4 and 5. After each set-up the Demo Game Cup (seeded first) is unchanged.
- [ ] **Step 2–4:** FAIL → implement → PASS. Commit `feat(tournament): the test run's scenarios and their set-up (dev only)`.

### Task 5: The driver

**Files:**
- Create: `modules/tournament/src/test-run/driver.ts`.
- Modify: `modules/tournament/src/main.ts`: one more dev-only `setInterval` (every 5 s) beside the scheduler; `clearInterval` on close.
- Test: `modules/tournament/test/test-run-driver.test.ts`.

**Interfaces:**
- Consumes: Tasks 1–4; `screenFeed(c, now)` (`src/screen-feed.ts`, what `GET /internal/tournament/screen` answers) to record `seen`.
- Produces: `tickTestRun(deps: DriverDeps, tenant: string): Promise<void>`. It locks the due run, reads the screen phase and adds its kind to `seen`, then runs steps from `step` while their scaled `at` has passed, saving `step` after each. On `"wait"` it stops for this tick. On an error it logs it and retries next tick; after 5 failures of one step the run goes `paused` with the error. After the last step it sets `done`. With `--crew me`, a crew step returns `"wait"` unless `next_requested` is set; the step clears it when taken. A failing step counts in `step_fails` and leaves its message in `error`.
- [ ] **Step 1: Failing tests** with a fake clock and fake actions: steps run at their times and in order; two ticks at once run each step once; a restart (a new `DriverDeps`) continues at the saved step; `"wait"` holds the run without failing; a step that throws 5 times pauses the run and `status` shows the error; a `--crew me` crew step waits until `next`; `paused` runs nothing; `seen` collects the phases the fake screen read answers.
- [ ] **Step 2–4:** FAIL → implement → PASS. Commit `feat(tournament): the test run's driver in the module's process (dev only)`.

### Task 6: The CLI: start, status, next, pause, resume, cleanup

**Files:**
- Create: `modules/tournament/src/test-run-cli.ts` (argument parsing and wiring only, as `test-cleanup-cli.ts`), `modules/tournament/src/test-run/commands.ts` (one function per command), `modules/tournament/src/test-run/status.ts` (`formatStatus`).
- Test: `modules/tournament/test/test-run-commands.test.ts`.

**Interfaces:**
- Consumes: `cleanTestRun`, `formatReport`, `CLEANUP_ORDER`, `moduleCleaner` (#1034); `AdminDev.revoke`.
- Produces: `startCommand(deps, tenant, args): Promise<string>`, `statusCommand`, `nextCommand`, `pauseCommand`, `resumeCommand`, `cleanupCommand(deps, tenant, runId?): Promise<{text: string; clean: boolean}>`.
- [ ] **Step 1: Failing tests:** outside dev the CLI prints `refused: LANSTAGE_VERSION is …` and exits 1 before connecting (a spawn of the built file with no database URL). `start` without `--me` and with `--crew me` is 2 with usage, and so is `--phase` outside S4. A second `start` is refused while the first is not cleaned. `start` prints the run id, the Test Cup id and the five links with `?t=<id>` where named. `status` names the screen's kind, the next step and who acts. `cleanup` with fake cleaners and admin calls `cleanTestRun` for the Test Cup and then revokes the run, prints `clean` and sets `cleaned`, after which a new `start` is allowed. A cleaner that leaves rows prints them, exits 1 and keeps the state `cleaning`. A second `cleanup` prints `clean`.
- [ ] **Step 2–4:** FAIL → implement → PASS. Commit `feat(tournament): the test-run command (dev only)`.

### Task 7: Contracts, docs, stack smoke and checks

**Files:** `contracts/tournament.md` (a "Dev only: the test run" section: the command, the states, the people, the scenarios in one line each, "never the Demo Game Cup", and the link to the cleanup); `docs/operations/dev-server.md` (one paragraph beside the Test Cup's cleanup: how to start a slot, follow it and clean up); `modules/tournament/README.md` (the shell command); `modules/tournament/ci/stack-smoke.sh`.

- [ ] **Step 1: A test across the demo cup:** in `test-run-driver.test.ts`, during a running S1, `seedDemoCup` (hourly path) changes neither cup, and the Test Cup's sessions are not in the Demo Game Cup's list (Review Focus 1).
- [ ] **Step 2: Stack smoke** (the CI stack is `LANSTAGE_VERSION=dev`): `start --scenario S4 --phase last_call --crew sim --speed fast`; wait at most 3 min until `status` shows `screen: last_call`; `cleanup` → `clean`; `cleanup` again → `clean`; a `start` refused while a run is active (checked before the cleanup).
- [ ] **Step 3: Checks:** `scripts/check-module tournament`, `scripts/check-naming`, `scripts/check-tenancy`, `scripts/check-file-size`. All pass.
- [ ] **Step 4:** Commit `docs(tournament): the test run in the contract and the dev-server guide`. The PR body (AGENTS.md, PR body) has the closing line for #1041 and `Risk: high`. Its `Verification run:` is the stack smoke. The issue's own "done when" (the lead's S0 runs of S1, S2 and S3 on the dev server, then the PO's S1) follows the merge; it cannot run before the code reaches the dev server.

## Questions for the maintainer (each with the plan's recommendation; the plan follows it unless told otherwise)
- **Q1, where the run lives:** the issue's command is a `docker compose exec`, which ends when the shell does, while a slot lasts an hour. **Recommend:** the driver runs in the tournament container's own process (a dev-only interval, its state in a table), so the run outlives the shell and a redeploy, and every command is quick. The other choice, `start` staying in the foreground for the hour, loses the run with the terminal.
- **Q2, the timelines:** the playbook's timelines are not in the repo; Scenarios above is this plan's reading of the issue. **Recommend:** the PO confirms them or pastes the playbook's own; the times live in `scenarios.ts` as data, so a change is one line.
- **Q3, `fast`:** ÷ 6 (an hour in ten minutes; the screen's 5-minute reveal is not shortened, as it is the screen's own clock). **Recommend:** ÷ 6.
- **Q4, S2/S3's past sessions:** played through at once by the same routes, then backdated by changing only the tournament's own session times, rather than written straight into the tables. **Recommend:** through the routes, so the standings, the stories and the agenda are what a real evening makes.
- **Q5, `--crew me`:** the PO acts as crew with their own account's rights; the run grants them nothing (admin's `existing_user` grants nothing by contract). **Recommend:** yes; the PO is the event's owner on the dev server.
- **Q6, the session values in the run row:** the minted sessions' values are kept in the run row (dev only) so the driver can act after a restart; the cleanup's revoke ends them. **Recommend:** yes. Keeping them only in memory would end the run at every redeploy.
