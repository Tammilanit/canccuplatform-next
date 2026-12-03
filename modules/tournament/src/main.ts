/** Start the tournament: config, migrations as the migration role, then serve as the app role. */
import pg from "pg";
import {
  AdminClient,
  Bus,
  Outbox,
  RightsChecker,
  ServiceIdentity,
  TenantResolver,
  ValkeyStreamStore,
  checkLoginRole,
  createHealth,
  createLogger,
  loadConfig,
  postgresCheck,
  runMigrations,
  serviceKeyFromEnv,
  tenantsStorage,
  valkeyCheck,
  withTenant,
} from "@canccu/kit";
import { buildApp } from "./app.js";
import { APP_ROLE, MIGRATIONS_DIR, poolDb } from "./db.js";
import { dropSeen, handleMatchesEvent } from "./derive.js";
import type { AppDeps } from "./http.js";
import { dropOldKeys } from "./idempotency.js";
import { httpGames } from "./games.js";
import { httpMatches } from "./matches-client.js";
import { everySessionIsMember, tenantsPeople, tenantsSeries } from "./people.js";
import { runSchedule } from "./schedule.js";

const PORT = 8080;
/** pg_advisory_lock key of the tournament migrations; each module has its own. */
const MIGRATION_LOCK = 0x70a7e;
const OUTBOX_RETRY_MS = 2000;
/** Sign-up opens and closes on the minute; a tick this often keeps the screens on time. */
const SCHEDULE_MS = 15_000;
const UPKEEP_MS = 3_600_000;
const FILES_DIR = "/files";

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`missing environment variable(s): ${name}`);
  return value;
}

async function migrate(url: string, loginRole: string): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await runMigrations(client, MIGRATIONS_DIR, {
      ledger: "tournament_migrations",
      lock: MIGRATION_LOCK,
      appRole: APP_ROLE,
      grantTo: loginRole,
    });
  } finally {
    await client.end();
  }
}

async function main(): Promise<void> {
  const config = loadConfig();
  const log = createLogger(config.module);
  const databaseUrl = env("CANCCU_DATABASE_URL");
  const tenantsUrl = env("CANCCU_TENANTS_URL");
  await migrate(
    env("CANCCU_MIGRATE_DATABASE_URL"),
    decodeURIComponent(new URL(databaseUrl).username),
  );

  const pool = new pg.Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 1500 });
  pool.on("error", (err) => {
    log.warn({ err }, "postgres connection lost");
  });
  const first = await pool.connect();
  try {
    await checkLoginRole(first);
  } finally {
    first.release();
  }

  const service = new ServiceIdentity({ module: config.module, key: serviceKeyFromEnv() });
  const store = ValkeyStreamStore.fromUrl(config.valkeyUrl);
  // Subscriptions block in XREAD on their connection; the health check's PING gets its own.
  const listenStore = ValkeyStreamStore.fromUrl(config.valkeyUrl);
  const listener = new Bus(listenStore, config.module, log);
  const tenants = new TenantResolver({
    tenantsUrl,
    service,
    platformHosts: [
      process.env.CANCCU_SIGNIN_HOSTNAME,
      process.env.CANCCU_SUPERADMIN_HOSTNAME,
    ].filter((h): h is string => !!h),
    ...(process.env.CANCCU_IP_MODE === "demo" ? { ipMode: { version: config.version } } : {}),
  });
  const rights = new RightsChecker(new AdminClient(config.adminUrl), { service });
  const db = poolDb(pool);
  const outbox = new Outbox(new Bus(store, config.module, log), db, { log });
  const now = () => new Date();
  const deps: AppDeps = {
    db,
    outbox,
    rights,
    tenants,
    service,
    log,
    now,
    matches: httpMatches(env("CANCCU_MATCHES_URL"), service),
    // Unset until the games module is deployed: the catalogue is then empty and games go by name.
    games: httpGames(process.env.CANCCU_GAMES_URL ?? ""),
    people: tenantsPeople(tenantsUrl, service),
    members: everySessionIsMember,
    filesDir: FILES_DIR,
    storage: tenantsStorage(tenantsUrl, service),
    series: tenantsSeries(tenantsUrl),
    health: createHealth({
      module: config.module,
      version: config.version,
      checks: { valkey: valkeyCheck(store), postgres: postgresCheck(() => pool.query("SELECT 1")) },
    }),
  };
  listener.subscribe(["tenants", "admin"], (event) => {
    if (event.source === "tenants") tenants.handleEvent(event);
    else rights.handleEvent(event);
  });
  // The runs of the sessions report on each event's own matches stream (design section 12).
  listener.subscribeTenants(["matches"], (event) => handleMatchesEvent(deps, event));

  const app = buildApp(deps);
  await app.listen({ host: "0.0.0.0", port: PORT });
  log.info({ port: PORT, version: config.version }, "tournament started");

  const served = async (): Promise<string[]> => {
    const { rows } = await db.global((c) =>
      c.query(`SELECT tenant_id FROM tournament_tenants`, []),
    );
    return (rows as { tenant_id: string }[]).map((r) => r.tenant_id);
  };
  const resend = setInterval(() => {
    outbox.flushAll().catch((err: unknown) => {
      log.warn({ err }, "sending the outbox failed");
    });
  }, OUTBOX_RETRY_MS);
  const schedule = setInterval(() => {
    void (async () => {
      for (const tenant of await served()) {
        await runSchedule(deps, tenant).catch((err: unknown) => {
          log.warn({ err, tenant }, "the tournament schedule failed");
        });
      }
    })().catch((err: unknown) => {
      log.warn({ err }, "the tournament schedule failed");
    });
  }, SCHEDULE_MS);
  const hourly = setInterval(() => {
    void (async () => {
      for (const tenant of await served()) {
        await withTenant(tenant, () =>
          db.tenant(async (c) => {
            await dropOldKeys(c, now());
            await dropSeen(c, now());
          }),
        );
      }
    })().catch((err: unknown) => {
      log.warn({ err }, "tournament upkeep failed");
    });
  }, UPKEEP_MS);
  for (const t of [resend, schedule, hourly]) t.unref();

  const stop = async (): Promise<void> => {
    for (const t of [resend, schedule, hourly]) clearInterval(t);
    await app.close();
    // A dependency that is down may never answer; do not let it hold the exit.
    const grace = new Promise((resolve) => setTimeout(resolve, 2000).unref());
    await Promise.race([
      Promise.allSettled([store.close(), listenStore.close(), pool.end()]),
      grace,
    ]);
    process.exit(0);
  };
  process.once("SIGTERM", () => void stop());
  process.once("SIGINT", () => void stop());
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
  process.exit(1);
});
