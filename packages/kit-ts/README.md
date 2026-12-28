# @lanstage/kit (TypeScript)

Shared plumbing for platform modules, following [contracts/admin.md](../../contracts/admin.md) and [contracts/tenants.md](../../contracts/tenants.md): event bus, `/health`, settings client, rights check, error body, JSON logging and tenancy. The core has no web framework. Two small adapters connect it to one: `@lanstage/kit/fastify` and `@lanstage/kit/web` (Web `Request` → `Response`: Hono and any fetch-style server).

## Install (from a module)

```json
{ "dependencies": { "@lanstage/kit": "file:../../packages/kit-ts" } }
```

`npm install` builds the kit (`prepare`). Node 26+, ESM only. Fastify is an optional peer: install it in the module if you use `@lanstage/kit/fastify`.

The kit reads `LANSTAGE_MODULE`, `LANSTAGE_VERSION`, `LANSTAGE_VALKEY_URL` and `LANSTAGE_ADMIN_URL`; `loadConfig()` throws at start and names any that is missing. `serviceKeyFromEnv()` reads `LANSTAGE_SERVICE_KEY` and `SecretBox.fromEnv()` reads `LANSTAGE_SECRETS_KEY` and `LANSTAGE_SECRETS_KEYS_RETIRED`, each throwing `ConfigError` the same way.

## Usage

```ts
import {
  AdminClient,
  Bus,
  RightsChecker,
  ServiceIdentity,
  SettingsClient,
  ValkeyStreamStore,
  createHealth,
  createLogger,
  loadConfig,
  postgresCheck,
  serviceKeyFromEnv,
  valkeyCheck,
  withTenant,
} from "@lanstage/kit";

const config = loadConfig();
const log = createLogger(config.module); // JSON lines on stdout
const store = ValkeyStreamStore.fromUrl(config.valkeyUrl);
const bus = new Bus(store, config.module, log);
const admin = new AdminClient(config.adminUrl);

// Bus: publish a tenant event to t:<tenant>:events:<module> (trimmed to ~10000 entries)
await withTenant("demo", () => bus.publish("screen.slide.shown", { slide: 3 }, { version: 1 }));

// Service identity: signs calls to other modules' /internal/ paths (LANSTAGE_SERVICE_KEY)
const service = new ServiceIdentity({ module: config.module, key: serviceKeyFromEnv() });

// Settings, per tenant: read on GET /internal/admin/settings/<module>?tenant_id=, then follow
// admin.settings.changed (never poll). It does not write: writes are a person's, on admin's API
// on the event's own hostname, where admin learns the tenant
const settings = new SettingsClient(admin, config.module, { service });
await withTenant("demo", async () => {
  await settings.ensure(); // the current tenant once (concurrent callers share the read)
  const rotation = settings.get("rotation_seconds", 10);
});

// Rights: checks the lanstage_session cookie against GET /api/admin/session, cached ≤ 30 s.
// With `service`, an acting token (x-lanstage-acting) beside the bot's service identity is the
// person's, for the tenant in scope: rights.fromHeaders(name => …), requireRight and withRight
// take it (contracts/admin.md, The acting token); never cached, refused without the bot's identity
const rights = new RightsChecker(admin, { service });
// Superadmin paths: 403 missing_right unless admin's `superadmin` is true (a missing field is
// false); answer them only on the superadmin hostname as well (contracts/admin.md). Such a
// session is bound to the platform: inside withTenant every rights call refuses it (NotSignedIn).
const session = await rights.requireSuperadmin(request.headers.cookie);

bus.subscribeTenants(["admin"], (event) => settings.handleEvent(event)); // re-reads that tenant
// A received event carries `entry_id`, its stream entry: the stream's order, unlike ids minted
// on several hosts' clocks.
bus.subscribe(["admin"], (event) => {
  rights.handleEvent(event); // drops the cache on admin.rights.changed and admin.look.changed
});

// Health: the shared /health shape; 200 for ok/degraded, 503 for down
const health = createHealth({
  module: config.module,
  version: config.version,
  checks: { valkey: valkeyCheck(store), postgres: postgresCheck(() => pool.query("SELECT 1")) },
});
```

### Fastify

```ts
import Fastify from "fastify";
import { install, requireRight } from "@lanstage/kit/fastify";

const app = Fastify();
install(app, { health }); // /health, error body for every non-2xx, X-Correlation-Id, origin check
app.post("/slides", { preHandler: requireRight(rights, "screen.slides.edit") }, async (request) => {
  return { by: request.session?.userId };
});
```

### Web (Hono, fetch handlers)

```ts
import { healthHandler, withKit, withRight } from "@lanstage/kit/web";

app.get("/health", (c) => healthHandler(health)(c.req.raw));
// session is Session | null: null when a module signs the request (with { service })
const edit = withRight(rights, "screen.slides.edit", async (req, session) =>
  Response.json({ by: session?.userId }),
);
export default { fetch: withKit(router, log) }; // error body + correlation id around everything
```

Throw `new KitError("text", { status: 400, code: "slide_invalid" })` (or `MissingRight`, `NotSignedIn`, …) and the adapter answers `{"error": {"code", "message"}}`. Unexpected errors become 500 `internal_error`, with the details only in the log.

### Errors from admin

`SettingsClient` only reads: a write is a person's, on admin's API on the event's own hostname, where admin learns the tenant. An admin that can't be reached gives `AdminUnavailable` (503 `admin_unavailable`).

## Languages

- **Languages** (`i18n.ts`, #1601): `catalog(name, { en, fi }, log)` over a module's `i18n/en.json` and `fi.json`; `.words(lang)("key", values)` says a text in a language, ICU plurals included, and a Finnish text that is missing in English, logged once; `problems(en, fi)` is the coverage check a module's tests run. `clock`, `day` and `number` format by language (`20.30`, `la 14.11.`, `1 234,5`); `pageLanguage(event, own)` and `languageFromCookie(header)` (`LANGUAGE_COOKIE`, `lanstage_lang`) say whose language a page speaks. The twin of kit-py's `lanstage_kit.i18n`; see [docs/i18n](../../docs/i18n/README.md). `@lanstage/kit/i18n` imports it alone, with nothing of Node, for a browser bundle (the screen player, #1606).

## Tenancy

Every event is a tenant on one shared stack ([0013](../../docs/decisions/0013-multi-tenant-core.md), [contracts/tenants.md](../../contracts/tenants.md)). The kit makes a module tenant-safe by construction: everything that stores or reads data needs a tenant, and it comes only from the request's hostname or the bus message.

```ts
import {
  TenantResolver,
  tenantTransaction,
  tenantKey,
  tenantFile,
  checkInfoAccess,
} from "@lanstage/kit";
import { installTenancy } from "@lanstage/kit/fastify";

const tenants = new TenantResolver({
  tenantsUrl: process.env.LANSTAGE_TENANTS_URL ?? "",
  platformHosts: [
    process.env.LANSTAGE_SIGNIN_HOSTNAME,
    process.env.LANSTAGE_SUPERADMIN_HOSTNAME,
  ].filter((h): h is string => !!h),
});
install(app, { health });
installTenancy(app, tenants); // request.tenant + withTenant for the whole request; /health is exempt

app.get("/menu", async (request) => {
  checkInfoAccess(request.tenant!, { clientIp: request.ip, viewer: "guest" }); // 403 info_pages_closed
  const client = await pool.connect();
  try {
    return await tenantTransaction(client, (c) => c.query("SELECT * FROM pizza_menu")); // RLS sees only this tenant
  } finally {
    client.release();
  }
});

// Consumers: every tenant's t:<tenant>:events:pizza, new tenants without a restart; handler runs in event.tenant
bus.subscribeTenants(["pizza"], async (event) => {
  /* currentTenant() === event.tenant */
});
bus.subscribe(["tenants"], (event) => tenants.handleEvent(event)); // drop the resolver cache on tenants events
```

- **Context:** `withTenant(id, fn)`, `currentTenant()`, `requireTenant()` (throws `NoTenant`, a bug, never a user error).
- **Postgres:** `tenantTransaction` sets the tenant with `set_config('lanstage.tenant', id, true)` (SET LOCAL) inside one transaction, never per connection. Migrations write `TENANT_COLUMN_SQL` (the column defaults to the setting) and `rlsSql(table)` (RLS enabled, forced, and the policy); with no tenant set a query sees nothing and an insert fails. `checkAppRole(client)` refuses to start as a superuser or BYPASSRLS role, which RLS does not bind. `scripts/check-tenancy` lints the migrations ([docs/ci.md](../../docs/ci.md#tenancy)).
- **Names:** `tenantStream(module)` → `t:<tenant>:events:<module>`, `platformStream(module)` → `events:<module>`, `tenantKey(module, …parts)` → `t:<tenant>:<module>:…`, `platformKey(module, …parts)` → `<module>:…` (a key that spans every event by design, such as screen's render queue; ids and times only, never an event's content; modules `t` and `events` refused), `tenantFile(module, path)` → `/files/<tenant>/<module>/<path>` (refuses `..`), `platformFilesDir(module)` → `/files/_platform/<module>/`. Modules spell no raw keys.
- **Bus:** `publish` uses the current tenant (or `{ tenant }`); without one it throws `NoTenant`. Platform events need `{ platform: true }`, and only a module whose contract says so emits them. A consumer drops a message whose `tenant` does not match its stream. A handler that throws runs again in place, 500 ms later and doubling (up to 10 s), five times in all (`handlerTries`, `retryMs`); then the event is logged as `event skipped after failed handler` and skipped, so one bad event cannot stop the stream. Later events of that subscription wait meanwhile, and a handler may see the same event more than once, so handlers must be idempotent.
- **Resolution:** `TenantResolver` asks `GET /internal/tenants/resolve?host=` and caches the answer, for at most 10,000 hosts, for 30 s or until a tenants event (any tenants event also drops cached unknown hosts). An unknown host is 404 `not_found` with no detail; the platform's own hostnames return `{ kind: "platform" }` (adapters answer 404 unless `platformHosts: "serve"`). A module that installs tenancy on its whole app rather than on a plugin names its module paths in `servicePrefix` (`/internal/screen/`): those resolve no tenant from the Host, since another module calls them by service name, and need `installServiceIdentity`. The IP-mode demo stack (`ipMode: { version }`) serves only the `demo` tenant, only on an IP literal and only while the version is `dev`; it asks `GET /internal/tenants/ip-mode`. `byId(tenantId)` asks `GET /internal/tenants/tenants/{tenant_id}` for another event's context in every status (`null` for an unknown id, that is a 404; any other failure is `TenantsUnavailable`, as in kit-py), uncached, only for actions that span events. Every call to the tenants module has a limit (`timeoutMs`, by default `TENANTS_ASK_TIMEOUT_MS`, 5 s, as kit-py's client has; #1696): past it the call is aborted and is `TenantsUnavailable`, as an unreachable module is, so a caller that sets no limit of its own is never held up by a tenants module that hangs. Env: `LANSTAGE_TENANTS_URL`, `LANSTAGE_SIGNIN_HOSTNAME`, `LANSTAGE_SUPERADMIN_HOSTNAME`.
- **Access:** `checkScreenAccess` (device token; with `screen_access: restricted`, or none given, also the venue address unless the emergency switch is off until `disabled_until`; 401 `device_unknown`, 403 `venue_ip_refused`), `newDeviceToken`, `hashDeviceToken` and `deviceTokenMatches` (store only the hash), `checkInfoAccess` (the info-page mode), `checkAdminAccess` (`admin_access`: venue or Tailscale, `LANSTAGE_TAILSCALE_CIDRS`). `clientIp` is the address Caddy forwards (Fastify `trustProxy` set to Caddy only).
- **Event files** (#949; contracts/tenants.md, Event storage): `eventFiles(tenantsUrl, service, { root, log })` for a module whose uploads may move to the event's own bucket. Write the file as before (reserve, write, rename), then `offer(path, bytes)` (a failure is logged; the file stays local). `open(path)` reads the local file, else the bucket copy through tenants' `read-url` at the address tenants checked, never following a redirect (`null` when it is in neither, 503 `storage_unavailable` when the bucket cannot be reached). `remove(path)` → `{ localBytes }` (0 for a file in the bucket, which tenants deletes there); release what was reserved, as before: tenants counts a moved file's bytes again when it is forgotten. `localCopy(path)` downloads a moved file to `tmp/remote-…` for a job, which deletes it. `reofferAll()` offers every file again except `tmp/`, the hourly repair for a lost offer.
- **Leak tests** (`@lanstage/kit/testing`): `assertTenantIsolation({ seed, read })` seeds a marker per tenant and fails with `TenantLeak` if one tenant reads the other's, or if a tenant cannot read its own (the test would prove nothing). For a consumer, seed with `deliverAs(handler, tenantEvent(tenant, type, data))`.

## Service identity

Internal paths (`/internal/<module>/…`) take no session; modules prove they belong to the stack with the header `x-lanstage-service`: `v1.<caller>.<audience>.<expires>.<HMAC-SHA256>`, valid for 60 s and for one audience only. Every module holds the same key, `LANSTAGE_SERVICE_KEY` (at least 32 characters; a `local-only` placeholder runs only while `LANSTAGE_VERSION` is `dev`), so it proves "a module of this stack", not which one beyond honesty.

```ts
import { installServiceIdentity, requireRight } from "@lanstage/kit/fastify";

const service = new ServiceIdentity({ module: "pizza", key: serviceKeyFromEnv() });
await fetch(`${tenantsUrl}/internal/tenants/…`, { headers: service.headers("tenants") });
installServiceIdentity(app, service); // every /internal/ request: valid token or 401 service_unauthenticated; request.service
app.get("/orders", { preHandler: requireRight(rights, "pizza.orders.read", { service }) }, handler);
```

- `verify(value)` gives the caller; `require(value, ["admin"])` also limits who (403 `service_forbidden`).
- With `{ service }`, `requireRight` lets a module through on its own rights only (`serviceHasRight`: `pizza` holds `pizza.*`, never another module's or admin's); `request.session` is then null, and `withRight`'s handler gets `session: Session | null`. Web: `withServiceIdentity(service, handler)` and `withRight(…, { service })`.
- `TenantResolver({ service })` signs its calls to the tenants module, and `SettingsClient` its reads from admin.

## Secrets

`SecretBox` seals secrets at rest (bot tokens, provider keys) with AES-256-GCM: `cs1.<key version>.<nonce>.<ciphertext>`, the same format as kit-py.

```ts
const box = SecretBox.fromEnv(); // LANSTAGE_SECRETS_KEY=<version>:<base64 of 32 bytes>
const aad = `bot:token:${tenant}:${applicationId}`; // binds the value to its row
const sealed = box.seal(token, aad);
const plain = box.openText(sealed, aad); // SecretUndecryptable on any mismatch (a bug, never shown)
if (box.needsRotation(sealed)) await save(box.rotate(sealed, aad));
```

Rotation: make the new key current and list the old one in `LANSTAGE_SECRETS_KEYS_RETIRED` (`<version>:<key>,…`) until every value is re-sealed.

## Event pages: CSP and origin check

- `eventPageCsp(newNonce(), hostname, { page: "surface" | "admin" | "sign_in" })` is the contract's policy ([theming.md](../../contracts/theming.md#the-csp-of-event-pages)); the nonce goes on the page's own `<style>` block. `sandbox` sets a separate sandbox origin.
- `checkOrigin(method, path, origin, host, secFetchSite)` throws 403 `origin_refused` for `Origin: null` on `/api/…` and for a state-changing request from another origin (or cross-site without Origin). The adapters run it on every request (`install`, `withKit`; `originCheck: false` turns it off).

## Postgres connections

- **Migrations:** `runMigrations(client, dir, { ledger, lock, appRole, grantTo })` runs each new `*.sql` file in `dir` once, in name order, each in its own transaction, recorded in the ledger table; then grants the app role to the login role. The whole run holds the platform-wide advisory lock `PLATFORM_MIGRATION_LOCK` (the same key in kit-py) around the module's own `lock`, so modules starting at once migrate one after the other. The same behaviour as kit-py's `run_migrations`.

- **Tracked clients:** `trackTransactions(client)` wraps a checked-out connection and follows its BEGIN/COMMIT/ROLLBACK; `tenantTransaction` then refuses to start inside the caller's own transaction, whose COMMIT it would otherwise end early. `release()` passes through.
- **Outbox:** `new Outbox(bus, db)` sends a write's events only once it has committed, and never loses them, as kit-py's `Outbox`: `await outbox.add(client, type, data, { version: 1 })` inside the write's tenant transaction stores the event (built as `Bus.publish` would, by `bus.envelope`), `await outbox.flush()` after the commit sends it, and `outbox.flushAll()` (on a timer in every container) sends what a failed flush left. `db` is the module's Db (`tenant(fn)` for the tenant in scope and `global(fn)`, as its app role); the tables `<module>_outbox` and `<module>_outbox_tenants` are in the module's migrations, as the comment in `src/outbox.ts` shows. Delivery is at least once with the same event id, in order per tenant.
- **Login role:** `checkLoginRole(client)` at start, before `SET ROLE` to the app role, refuses a login role that is a superuser, has BYPASSRLS or owns tables (it could switch RLS off). `checkAppRole` still checks the role the queries run as.

## No state

The kit writes nothing to disk. Its only in-memory items are the rights cache (≤ 30 s per session), the current settings per tenant served, parsed venue address lists (≤ 1024), the tenant resolver's cache (≤ 30 s per host) and the bus's dedupe list of recent event ids and stream positions. Sessions live in admin (Postgres) and events in Valkey.

## Tests for modules

`@lanstage/kit/testing` exports `MemoryStreamStore`, an in-memory `StreamStore` that records every `xadd` call, and `requireTestDatabase(client)`, which rejects unless the client is connected to a database whose name ends in `_test`; module tests call it before they drop or empty tables ([docs/ci.md](../../docs/ci.md#modules)). `findStoredValues(client, { tablePrefix, values })` is the privacy sweep: it reads every text, varchar, char, json and jsonb column (and arrays of them) of the module's tables from `information_schema` and answers each table and column that still holds one of the values, case-insensitively, so a privacy delete test covers a column added later without anyone editing it; the client must see every row (a superuser or BYPASSRLS).

## Check

```sh
npm ci && npm run lint && npm run typecheck && npm test
```

CI runs the same commands through `scripts/check-module packages/kit-ts`, with the integration tests below (job `lint-types-test (kit-ts)`).

## Integration test

The store and bus run against the real Valkey from the Compose stack: publish with MAXLEN (exact and `~`), subscribe, dedupe of an entry added twice, and tenant streams found by `scan` and read per tenant. Row-level security runs against the real Postgres, as a plain app role the test creates (a superuser bypasses RLS). Each test is skipped unless `LANSTAGE_VALKEY_URL` or `LANSTAGE_DATABASE_URL` is set, so the check above stays offline.

```sh
docker compose -f ../../deploy/compose.yml -f ../../deploy/compose.test.yml up -d --wait valkey postgres
# lanstage_test is made once, as in docs/ci.md#modules (Locally)
LANSTAGE_VALKEY_URL=redis://127.0.0.1:6379 \
LANSTAGE_DATABASE_URL=postgres://lanstage:lanstage-local-only@127.0.0.1:5432/lanstage_test \
  npx vitest run test/valkey.integration.test.ts test/postgres.integration.test.ts
docker compose -f ../../deploy/compose.yml -f ../../deploy/compose.test.yml down
```

`compose.test.yml` publishes Valkey and Postgres on `127.0.0.1` only. CI runs these in the `lint-types-test (kit-ts)` job; `integration (kit)` passes when it does.
