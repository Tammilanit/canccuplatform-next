# Step 6 (Bot): deep review

This review covers the whole change of step 6, from the tag `step-5` to `origin/main` at `b442cd84af590ce522ada3d4daaeb2a460a7b2f7`: 52 commits, 1,236 files, about 87,700 lines added. Most of the bot's share is new in this step: the `bot` module (about 11,200 lines of source in `modules/bot/src/lanstage_bot/`, 57 test files), the fake Discord in the Python kit, the acting token in admin and both kits, Screen's bot widgets, and the Discord page. The same range also holds the parallel tracks' work: screen (living screen), theming (studio and presets), moments (airtime, announcement levels), pizza (#789), admin home and tenants (organiser access). Those were read only where the bot depends on them or where they changed a contract.

It was read against these sources:
- [AGENTS.md](../../AGENTS.md).
- The step's plans: [docs/plans/issue-121.md](../plans/issue-121.md) and [docs/plans/issue-122.md](../plans/issue-122.md), and [docs/briefs/step-6-bot.md](../briefs/step-6-bot.md).
- The contracts: `contracts/bot.md`, `contracts/bot.openapi.yaml`, `events.md` (Bot and the `bot.*` rows), `screen.md` (the bot widgets), `admin.md` and `admin.openapi.yaml` (the acting token), `flags.yaml`, `agenda.md` (the internal now read), and the conventions in `contracts/README.md`.

The step's issues are #121, #760, #761, #762, #764, #122, #849, #850, #851, #765 and #852. This review does not repeat the findings already filed in the follow-up issues #757 and #831. Among those are:
- the gateway's uncaught frame errors;
- the shutdown order of the pool;
- the credential races and `key_version`;
- the bind callback's raw 500;
- the router's network work inside the receive loop;
- the duplicate tenants handling in every container;
- the per-interaction `Idempotency-Key`;
- the `INTENTS` test gap.

Several #831 findings are already fixed at this head, with tests: the stats guest check (`stats.py:42`), the stats `²` check, and clone's non-object body (`clone.py:169`).

## Architecture

**What holds up**
- **One module, a pool of clients, a lease per application.** One container holds an application's gateway session (`lease.py`), and the others serve HTTP. The design keeps "one event's trouble stays its own": each application has its own `RestClient` with its own buckets, global pause and invalid-request breaker (`rest.py`), and status changes are per tenant.
- **Durable side effects.** Counts are idempotent through primary keys, and they go out on the bus through the outbox in the same transaction (`counts.py`, migration `005_counts.sql`). Living messages (`living.py`) run only in the lease holder. They are guarded by `version`/`shown_version`, so a change recorded during an edit stays due, and a failed edit is retried by the next tick. DMs and run-of-show posts go through the holder's own queue.
- **Modules talk through contracts.**
  - The bot reads agenda through `/internal/agenda/now` (its `NOW_READERS` now includes `bot`).
  - It reads pizza, moments, tenants and theming through their APIs and events, and acts on other modules only through the acting token (`acting.py`).
  - Screen reads the counts through `/internal/bot/...` with the service identity (`screen/src/compose/bot-live.ts`).
  - No module reads another's tables.
- **Migrations.** `001`–`008` of the bot and admin `008_acting_tokens.sql` are additive (`IF NOT EXISTS`). Every per-tenant table has FORCE RLS, and each of the four new global tables is justified in `scripts/tenancy-global-tables.txt`.
- **File size.** No source file is over about 400 lines; the largest is `interactions.py`, at 375.

**What one PR's review could not see**
- **Three ways to send to Discord.**
  - `living.py`: a holder-side tick with persistent retry.
  - `run_of_show.py`: the holder's queue, a claim row, and bus-retry release.
  - `posts.py`: a direct `as_bot` call from any container, a claim row, and bus-retry release.

  Only the first survives a Discord outage longer than the bus's in-place retries (about 7.5 s over five tries) and stays inside the per-application rate limiter. The other two lose a post after a short outage, and `posts.py` sends every edit from every container, past the client's queue (non-blocking findings below). Moving announcements and reminders onto the living editor's pending-row model would fix both and remove the duplicated claim and release code.
- **The last link broke an earlier link's invariant.** Unbind (`guild.py:62`) and clone keep the rule that purposes name the bound guild's channels. The legacy import (#852 link, `legacy_import.py:210`) writes the legacy guild's channels as purposes before any binding, and `bind.py` never checks the purposes against the guild it binds.
- **Load on tenants.** Feeds and the living editor read the tenant context with `fresh=True` every 5 s for each bound event (`feeds.py:93`, `living.py:129`). That was added to fix staleness, but `TenantResolver.by_id` is not cached, so 100 events on the shared bot make about 40 requests a second to tenants around the clock. Cache invalidation already exists (`directory.forget` on tenant events).

## Security

**What holds up**
- **The acting token** (admin `acting.py`, kit `rights.py`/`rights.ts`).
  - Two keys open the mint: the bot's service identity plus `LANSTAGE_BOT_ADMIN_KEY`, compared with `hmac.compare_digest`.
  - Admin stores only the token's SHA-256, and the token lives 60 s.
  - Admin answers a check only to the module the token names and only in the tenant it names, with one 401 for every refusal.
  - The rights are cut to that module and never include `admin.rights.write`, a role-only right or `superadmin`.
  - Both kits take the token only beside the bot's verified service header, and never cache the answer.
- **The bind flow** (`bind.py`).
  - The `state` is single-use, kept under a hashed Valkey key, and lives 10 min.
  - The guild comes from Discord's code exchange, not from the query.
  - Manage Server is proved from the person's own guild list, and the person must be the admin who started the flow.
  - The redirect goes only to the tenant's `primary_hostname`, so it is not an open redirect.
- **Rights.** Every `/api/bot/` route matches bot.md: the event-admin role for writes, `bot.connection.read` plus the admin-access rule for reads. The superadmin unbind needs both the superadmin host and the superadmin session.
- **The edge.** Caddy refuses `/bot/internal/*`, `/bot/api/*` and `/bot/health` at the edge and never routes `/internal/bot/*`, and the smoke checks the latter. Inside the bot, those paths take only the `screen` service identity.
- **Secrets.** The bot token and the client secret are sealed with tenant- and application-bound AAD. They are write-only, and never appear in a view, an event or an audit entry.
- **Component custom ids** are MAC-bound to the tenant and expire.
- **Sends and HTML.** Every send goes through the guard: no pings, and links off the event's hosts stripped. The urgent role refuses `@everyone`. Page HTML is escaped throughout. No SQL interpolates input.
- **Privacy.** Opt-outs hide a person in every count and path, private voice rooms are never named, and no Discord id leaves through the counts paths.

**What is wrong**
- **Interaction tokens reach the logs (blocking).**
  - Each interaction's secret token sits in the path of the Discord REST URL: `interactions.py:111` (`/interactions/{id}/{token}/callback`), `:342` and `:366` (`/webhooks/{app}/{token}/messages/@original`), and `router.py:232`.
  - `rest.py:224` sends these URLs with `httpx`. httpx 0.28 logs every request as `HTTP Request: <method> <full url> ...` at INFO.
  - The kit's `create_logger` sets the root logger to INFO with a stdout handler (`create_logger` in `packages/kit-py/src/lanstage_kit/log.py`: its `level` defaults to INFO, and it calls `root.setLevel(level)`), and nothing in the repo turns the `httpx` logger down.
  - So every `/announce`, `/ticker` or "Send to the screen" writes the live interaction token into the container's log. For 15 minutes, anyone who can read the logs can use it without the bot token to post follow-ups as the bot in that channel, with any `allowed_mentions`, `@everyone` included, which gets around the guard.
  - The same line carries Discord's signed attachment CDN URLs (`attachments.py`).
  - The step's own design treats a log as a leak path: the acting token is stored hashed, so that "a token copied out of a log opens nothing".

## Contracts

**What holds up**
- **Routes.** Every route in `bot.openapi.yaml` is served, except `/api/bot/presence/playing` and `/voice`, which the plan defers to link 2b (#853).
- **Events.** Every `bot.*` event the code emits is listed in bot.md and events.md, and the payloads match field for field: `connection.changed`, `guild.bound`/`unbound` (with the `moved` reason), `purposes.changed`, `presence`/`activities`/`voice`/`messages.counted` and `client.changed`.
- **Codes, defaults and constants** are used as written. Among them:
  - the 10-minute bind state;
  - the 15-minute leave and button age;
  - back-off from 1 s to 300 s;
  - the 10 s handler deadline;
  - the 500-DM cap;
  - one edit per minute;
  - the 7-day check cache;
  - `hours` up to 72 (default 24);
  - the photo limits of 20 MB and the Discord CDN.

  The intents, the purposes catalogue, command names, flags, rights and the user-facing reply texts match the contract too.
- **The acting token** matches `admin.md` and `admin.openapi.yaml`: the header names, the 60 s lifetime, `no_account`/`not_a_member`, the module cut, and the 401 for every refusal.
- **Screen's reads** (`bot-live.ts`, `sources.ts`, `stats.ts`) take exactly the shapes bot.md and screen.md fix: `channels`, `player_count`, three-interval liveness, 30 s rereads, 6 rooms and 3 games.
- **Additive changes ship with their users.** Every additive contract part of the step has code that uses it ([0029](../decisions/0029-additive-contracts-ship-with-consumers.md)).

**Breaking changes: none.** Every removed line in `git diff step-5..HEAD -- contracts/` is a rewording, a move or a widening:
- `bot.openapi` went from 1.0.0 to 1.1.0 and gained 503 `discord_not_configured`.
- Agenda's internal now read went from "only screen" to "screen and bot".
- `putDraftPackage` moved to `theming/presets.openapi.yaml`.
- `pizza_menu_entry` was split into two supersets.
- The moments enums only gained values, and the deprecated fields stay.

**For the checkpoint's contract review.** Four defaults changed outside the bot, each with a note on what happens to stored values:
- tenants `admin_access`: `restricted` → `internet`;
- the new `screen_access` defaults to `internet`;
- screen `hub_qr`: `always` → `rotate`;
- pizza `last_call_minutes`: 10 → 5.

The two access defaults change the security posture of organiser pages and screens.

**Drift in the docs** (non-blocking, below):
- bot.md:179 says nothing reads message text, while "Send to the screen" takes the resolved message's words as its caption.
- bot.md's table list misses the four tables this step added.
- The README and openapi one-liners still say "connections part".

## Test quality

**What holds up**
- **Real dependencies.** The bot's tests run against a real Postgres (RLS), a real fake Discord over its own HTTP and gateway, and fake modules that check rights the way the real ones do.
- **Assertions on results.** They assert what can be observed: database rows, emitted events, audit entries, what Discord received, and the private sentence the person sees. They do not assert on mocks the tests set up themselves.
- **The security behaviours are covered:**
  - the acting token's scope, expiry, module and event binding, and its removal check;
  - bind state used once, the guild taken from Discord's answer, and the Discord account check;
  - component signatures and their age;
  - the guard and `allowed_mentions`;
  - opt-out hiding in every count and path;
  - credentials kept out of responses and audit;
  - a reader refused on almost every write route.
- **No new skip, xfail or `.only`.** `git diff step-5..HEAD | grep -E '^[-+].*(pytest\.mark\.(skip|xfail)|\.skip\(|\.only\(|it\.todo|skipif|pytest\.skip)'` finds only two `pytest.skip` lines of the existing kind: they skip when `LANSTAGE_DATABASE_URL` is not set, and CI sets it.
- **The moments deletions.** In moments (#791), `story-pizza-done.test.ts`, `story-catalogue.test.ts` and the refusal blocks of `arbiter.test.ts` and `review-edges.test.ts` were deleted together with the behaviour they tested ("queue instead of drop", "Pizza is here as announcement"). That is a removed feature, not a weakened test.

**What is weaker**
- **No-op assertions.** `modules/bot/ci/stack-smoke.sh` checks the sign-in gate with `[ "$code" = 401 ] && jq …`. Under `set -e`, a failure inside an `&&` list does not stop the script, so these lines never fail. The pytest suite covers the same refusals, so this is a gap, not missing coverage.
- **Protocol edges with no test:**
  - the gateway's fatal and new-session close codes;
  - a non-shared 429 counting toward the invalid-request breaker;
  - the bind state's Valkey TTL;
  - the photo fetch's https-only, 20 MB and no-redirect rules;
  - a non-admin refused on `POST /api/bot/guild/commands/sync` and on clone.
- **Wall-clock sleeps.** A few tests wait for timing with sleeps (`test_status.py:46`, `test_router.py:251/261`).

Blocking:
1. [security] modules/bot/src/lanstage_bot/rest.py:224 — Discord interaction tokens (in the REST path) are written to the container log by httpx's INFO request line
   Evidence: `interactions.py:342` builds `f"/webhooks/{self._application_id}/{data['token']}/messages/@original"`, and `rest.py:224-226` sends `self._http.request(job.method, self._api_url + job.path, …)`. httpx 0.28 logs `HTTP Request: PATCH https://discord.com/api/v10/webhooks/<app>/<interaction token>/messages/@original` at INFO. `create_logger` in `lanstage_kit/log.py` sets the root logger to INFO by default (`root.setLevel(level)`) with a stdout handler, and no code lowers the `httpx` logger. Every `/announce` then leaves a token in the log that, for 15 min, lets a log reader post as the bot with any mentions, past the guard.
   Fix: in `lanstage_kit.log.create_logger` (all Python modules), set `logging.getLogger("httpx")` and `logging.getLogger("httpcore")` to WARNING. Add a bot test that runs an interaction under `caplog` at INFO and asserts the interaction token appears in no record.
Non-blocking:
- [correctness] modules/bot/src/lanstage_bot/legacy_import.py:210 — the import writes the legacy guild's channels as purposes before any binding, and `bind.py:185` never checks or clears them. If the admin binds another guild (a test server first, as the runbook allows), its announcements, reminders and the board post into the unbound legacy guild, where the bot still sits. Drop purposes whose target is not a channel of the bound guild in `_bind`, or keep the legacy guild id with the imported purposes.
- [correctness] modules/bot/src/lanstage_bot/posts.py:110 — a post that fails for a short while is released "for the bus's next delivery". The other containers have already skipped the claimed row, and the bus retries in place for only about 7.5 s, so a Discord 5xx or a 429 longer than that drops the announcement for good. run_of_show.py:111 has the same shape. Keep the row pending and let the lease holder's tick retry it, as living messages do.
- [correctness] modules/bot/src/lanstage_bot/posts.py:174 — `changed` and `withdrawn` are handled by every container, since each reads every event (posts.py:8), and each sends the PATCH through `d.discord.as_bot`, past the application's `RestClient`. With N containers that is N edits per change, outside the per-event buckets and the breaker (bot.md: one event's trouble stays its own). Edit only from the lease holder, through `d.held(app_id).rest`.
- [correctness] modules/bot/src/lanstage_bot/living.py:321 — `_record` writes `verify = $8` unconditionally, so a `MESSAGE_DELETE` that sets `verify = true` (line 95) while an edit is in flight is overwritten with false. The deleted board then stays gone until the next agenda or pizza change. Clear only the flag that was read, as `version` does.
- [correctness] modules/bot/src/lanstage_bot/board.py:100 — the board's title carries the weekday in the event's zone, but nothing bumps the board's version at local midnight, so on a quiet night it shows the previous day until the next agenda or pizza event.
- [other] modules/bot/src/lanstage_bot/feeds.py:93 — `directory.context(tenant, fresh=True)` runs every 5 s for each live tenant, and the same happens in `living.py:129`. That is an uncached tenants request per event every 5 s (about 40/s at 100 events). Use the Directory cache, which `on_tenant` already invalidates.
- [docs] contracts/bot.md:179 — "never `MESSAGE_CONTENT`: nothing the platform does reads message text", while bot.md:134 and `photos.py:81` take the resolved message's `content` as the caption. Narrow the sentence to the gateway feeds.
- [docs] contracts/bot.md:14 — the "Tables" list misses `bot_counts_minute`, `bot_counts_hour`, `bot_activity_hour` and `bot_posts`, all added this step (migrations 005–007).
- [docs] contracts/README.md:14 — the bot row still reads "Bot contract, connections part" and leaves out commands, counts, stats, posts, living messages and DMs. The same holds for the `info.description` of `bot.openapi.yaml:7`.
- [test-gap] modules/bot/ci/stack-smoke.sh:18 — `[ "$code" = 401 ] && jq …` never fails under `set -e` (also lines 24 and 30), so the smoke passes when a signed-out caller gets 200. Use `[ "$code" = 401 ] || exit 1` or a `body_is` helper.
- [test-gap] modules/bot/src/lanstage_bot/gateway.py:20 — no test drives close codes 4007, 4009 or 4010–4013, so emptying `FATAL` or `NEW_SESSION` passes CI.
- [test-gap] modules/bot/src/lanstage_bot/rest.py:288 — no test has a non-shared 429 count toward the invalid-request breaker, or a `shared` one not count.
- [test-gap] modules/bot/src/lanstage_bot/bind.py:99 — the bind state's Valkey TTL is never exercised; `test_bind.py` checks only the computed `expires_at`.
- [test-gap] modules/bot/src/lanstage_bot/attachments.py:28 — https-only, the 20 MB cap (both checks) and `follow_redirects=False` are untested; `test_photos.py` covers only a foreign host.
- [test-gap] modules/bot/src/lanstage_bot/guild.py:154 — no test refuses a non-admin on `POST /api/bot/guild/commands/sync`, or on clone through the caller's own role (`clone.py:164`).
- [test-gap] modules/bot/tests/test_status.py:46 — waits `asyncio.sleep(0.08)` for a 0.05 s timer, and test_router.py:261 makes a negative assertion after a 50 ms sleep. Inject the clock or poll with `until(...)`.
Pre-existing:
- [docs] contracts/events.md:75 — lists `bot` as a consumer of `games.surge.started`, and events.md:301 still names `/screen announce`, but the bot subscribes to no games event (main.py) and the command is `/announce`.
Risk: high — the step's packages include secrets, sign-in and rights: the sealed bot credentials (#761), the acting token in admin and both kits (#762), and Discord role-to-rights and the guard (#762, #764). Those needed the maintainer's accept. The rest are normal: a new module, additive contracts and migrations, the Discord page. No breaking contract change and no destructive migration.
Findings: 1 blocking, 16 non-blocking, 1 pre-existing
Review verdict: changes b442cd84af590ce522ada3d4daaeb2a460a7b2f7
