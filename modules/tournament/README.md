# tournament

The tournament module serves [contracts/tournament.md](../../contracts/tournament.md): an event's tournaments (one by default, several allowed), their sessions with solo, members-only sign-up, the game master's crew page, season points and standings, the solo grand final and the champions page (#127, the [step 7 plan](../../docs/briefs/step-7-tournament.md#the-final-issue-set) and [design](../../docs/briefs/step-7-tournament/decisions.md)). Every session is a run of [matches](../matches/README.md) (purpose `tournament_session`); the scoring page and the reader are #128's, the bot's side #129's.

## How it works

- **Tenancy:** each request's event comes from its `Host` (the kit's `installTenancy`). Every table is per tenant under RLS; work runs as `canccu_tournament_app`. The global `tournament_tenants` lists the events served (the scheduler and the hourly upkeep reach each one).
- **One write, one session** (`store.ts`): every write locks the session's row (`FOR UPDATE`), does its work, bumps `revision` and stores its events in the outbox in the same transaction (E12). Each write carries an `Idempotency-Key` (`idempotency.ts`, E2); a call it makes on to matches carries a key derived from it, so a retry never makes a second run. Two people taking the last place are taken one after the other.
- **Sessions and runs** (`sessions.ts`, `routes-sessions.ts`, `matches-client.ts`): making a session makes its run on matches' owner API; the mode and settings change on both until Lock; every sign-up change puts the run's entrants in step; removing or cancelling a session cancels its run.
- **Sign-up** (`registration.ts`, `routes-players.ts`, `routes-me.ts`): one idempotent tap joins or leaves; members only (a sign-in link otherwise, U12 B); places; "I can't make it" after the close; Remind me; Ask to join; latecomers until Lock; reopen, close, delay and cancel (`knobs.ts`).
- **The schedule** (`schedule.ts`): every 15 s per event, the sessions not under way, taken with `FOR UPDATE SKIP LOCKED`: sign-up opens and closes, the last call goes out once per opening, the lobby opens before the start. Everything that moves people or locks something is the game master's button.
- **Events from the run** (`derive.ts`): the run's `matches.*` events on each event's matches stream become the catalogue's `tournament.*` ones (design section 12), each applied once (`tournament_seen`) and the run kept by revision.
- **Points and standings** (`points.ts`, `routes-finals.ts`): a settled run's placements through the tournament's points table (D2); standings by D3's chain through the core's `standings`; the finalists the standings propose and the lead confirms (E5); the champions and their photos (`photos.ts`, re-encoded without metadata, on the files volume within the event's quota).
- **Clone** (`clone.ts`), **privacy** (`privacy.ts`) and the **demo cup** (`dev-seed.ts`, `events/demo/tournament.yaml`).
- **Pages** (`pages/`): the crew page in the organiser shell (Run the event → Tournament): sessions, each as the game master's timeline with its knobs (`timeline-views.ts`, `knobs-views.ts`), the team maker, the set-up with the preview, standings and the final, settings; and in the hub's look My sessions and the champions. A run's button goes to matches' crew API as the person pressing it (`pages/ops.ts`, an allowlist), with their cookie and the form's own key.

## Check

```sh
npm ci && npm run lint && npm run typecheck && npm test
```

Run `npm ci` in `packages/kit-ts`, `packages/tourney-core` and `packages/ui` first (`scripts/check-module tournament` does it all). The tests need Postgres: `CANCCU_DATABASE_URL` naming a database whose name ends in `_test`; without it they are skipped. Matches is a fake in the tests (`test/fake-matches.ts`), answering as its contract says and playing the run's events.

## Environment

`CANCCU_DATABASE_URL`, `CANCCU_MIGRATE_DATABASE_URL` (the migration role), `CANCCU_TENANTS_URL`, `CANCCU_MATCHES_URL`, plus the kit's `CANCCU_MODULE`, `CANCCU_VERSION`, `CANCCU_VALKEY_URL`, `CANCCU_ADMIN_URL`, `CANCCU_SERVICE_KEY`. Optional: `CANCCU_GAMES_URL` (the games module, for the set-up form's catalogue pick; unset until it is deployed, then games go by name), `CANCCU_SIGNIN_HOSTNAME`, `CANCCU_SUPERADMIN_HOSTNAME`, `CANCCU_IP_MODE=demo` (only with version `dev`), `CANCCU_DEMO_EVENT_DIR` (the dev seed's `events/demo`). The champions' photos go to the shared files volume at `/files`.

Through Caddy: `/api/tournament/health`, the contract's `/api/tournament/…` paths, and the pages under `/tournament/` (the prefix stripped).
