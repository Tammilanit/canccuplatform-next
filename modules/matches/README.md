# matches

The matches module serves [contracts/matches.md](../../contracts/matches.md): every session is a **run** with a purpose, a mode and a format, its rounds, matches and teams, the game master's timeline with its undo until Lock, roster snapshots, score screenshot drafts, settled results and the bracket preview (#947, the [step 7 plan](../../docs/briefs/step-7-tournament.md#the-final-issue-set) and [design](../../docs/briefs/step-7-tournament/decisions.md)). The tournament is its first owner (`tournament_session`, #127); the bot does its Discord work (#129).

## How it works

- **Tenancy:** each crew request's event comes from its `Host` (the kit's `installTenancy`); the owner's internal paths (`/internal/matches/…`) name it in `tenant_id` and carry the kit's service identity. Every table is per tenant under RLS; work runs as `lanstage_matches_app`. The global `matches_tenants` lists the events served (the hourly upkeep drops day-old idempotency keys there) and `matches_outbox_tenants` the events with unsent events.
- **One write, one run** (`act.ts`): every write locks the run's row (`FOR UPDATE`), does its work, bumps `revision` and stores its events in the outbox in the same transaction (E12). Each write carries an `Idempotency-Key` (`idempotency.ts`, E2). Two presses of one step are taken one after the other: the second is told `step_done`.
- **The timeline** (`steps.ts`, `effects.ts`): the run's steps (move to lobby, take the roster, make the teams, announce, lock and start, start scoring, score ready) and each bracket match's (announce, start, start scoring, score ready), with who took each and when. A mode's unneeded steps are `not_needed`. Undo takes back the run's latest step until Lock; after Lock only Cancel, Delay and Restart.
- **Who runs it** (`runner.ts`): a run and each bracket match have a runner; someone else's press is `runner_elsewhere` until they take over. Pressing a step of a run nobody runs makes you its runner.
- **Teams** (`teams.ts`, `strength.ts`): random or balanced through the core's `build_teams`, with strengths from this event's settled runs of the same game (someone new counts as the average), keep-apart pairs, pins, swaps, places and the leftovers; last time's pairs are offered on `GET …/team-maker`, never applied.
- **Play** (`bracket.ts`): at Lock the core's format is built and frozen with a seed, the seed order is the crew's or from earlier results (else random), and round 1 is drawn; "Next round" is filled by the core's `next` with its own stored seed; `group_winner` decides a match, `bands` the placements. Solo over several rounds sums or averages places here.
- **The Discord work** (`discord.ts`, `answers.ts`, `rosters.ts`): buttons send `matches.run.*_requested` events; the bot's answers come back on its stream with `ref.module` `matches`. Nothing waits for them, so a down bot leaves every step open, with the roster by hand and "ask the bot again".
- **The preview** (`preview.ts`): the core's `fitting_formats` per team size, with an estimated length.
- **Privacy** (`privacy.ts`): the hub's export and delete.

## Check

```sh
npm ci && npm run lint && npm run typecheck && npm test
```

Run `npm ci` in `packages/kit-ts` and `packages/tourney-core` first (`scripts/check-module matches` does it all). The tests need Postgres: `LANSTAGE_DATABASE_URL` naming a database whose name ends in `_test`; without it they are skipped.

## Environment

`LANSTAGE_DATABASE_URL`, `LANSTAGE_MIGRATE_DATABASE_URL` (the migration role), `LANSTAGE_TENANTS_URL`, plus the kit's `LANSTAGE_MODULE`, `LANSTAGE_VERSION`, `LANSTAGE_VALKEY_URL`, `LANSTAGE_ADMIN_URL`, `LANSTAGE_SERVICE_KEY`. Optional: `LANSTAGE_SIGNIN_HOSTNAME`, `LANSTAGE_SUPERADMIN_HOSTNAME`, `LANSTAGE_IP_MODE=demo` (only with version `dev`).

Through Caddy: `/api/matches/health` and the contract's `/api/matches/…` paths. `/internal/matches/…` is reached only on the stack's network.
