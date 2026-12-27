/** Start matches: config, migrations as the migration role, then serve as the app role. */
import pg from "pg";
import {
  AdminClient,
  Bus,
  Outbox,
  RightsChecker,
  ServiceIdentity,
  SettingsClient,
  TenantResolver,
  ValkeyStreamStore,
  checkLoginRole,
  createHealth,
  createLogger,
  loadConfig,
  postgresCheck,
  runMigrations,
  serviceKeyFromEnv,
  valkeyCheck,
  withTenant,
} from "@lanstage/kit";
import { handleBotEvent } from "./answers.js";
import { buildApp } from "./app.js";
import { APP_ROLE, MIGRATIONS_DIR, poolDb } from "./db.js";
import { dropOldKeys } from "./idempotency.js";

const PORT = 8080;
/** pg_advisory_lock key of the matches migrations; each module has its own. */
const MIGRATION_LOCK = 0x3a7c4;
const OUTBOX_RETRY_MS = 2000;
const UPKEEP_MS = 3_600_000;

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
      ledger: "matches_migrations",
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
  const databaseUrl = env("LANSTAGE_DATABASE_URL");
  await migrate(
    env("LANSTAGE_MIGRATE_DATABASE_URL"),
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
    tenantsUrl: env("LANSTAGE_TENANTS_URL"),
    service,
    platformHosts: [
      process.env.LANSTAGE_SIGNIN_HOSTNAME,
      process.env.LANSTAGE_SUPERADMIN_HOSTNAME,
    ].filter((h): h is string => !!h),
    ...(process.env.LANSTAGE_IP_MODE === "demo" ? { ipMode: { version: config.version } } : {}),
  });
  const admin = new AdminClient(config.adminUrl);
  const rights = new RightsChecker(admin, { service });
  // Admin's own settings hold the event's language, the one module's settings another may read.
  const adminSettings = new SettingsClient(admin, "admin", { service });
  const db = poolDb(pool);
  const outbox = new Outbox(new Bus(store, config.module, log), db, { log });
  const now = () => new Date();
  const deps = {
    db,
    outbox,
    rights,
    tenants,
    service,
    log,
    now,
    devTools: config.version === "dev",
    language: async () => {
      await adminSettings.ensure();
      return adminSettings.get("language", "en");
    },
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
  // The bot's answers to the runs' requests come on each event's own bot stream.
  listener.subscribeTenants(["bot"], (event) => handleBotEvent(deps, event));
  listener.subscribeTenants(["admin"], (event) => adminSettings.handleEvent(event));

  const app = buildApp(deps);
  await app.listen({ host: "0.0.0.0", port: PORT });
  log.info({ port: PORT, version: config.version }, "matches started");

  const resend = setInterval(() => {
    outbox.flushAll().catch((err: unknown) => {
      log.warn({ err }, "sending the outbox failed");
    });
  }, OUTBOX_RETRY_MS);
  const hourly = setInterval(() => {
    void (async () => {
      const { rows } = await db.global((c) => c.query(`SELECT tenant_id FROM matches_tenants`, []));
      for (const { tenant_id } of rows as { tenant_id: string }[]) {
        await withTenant(tenant_id, () => db.tenant((c) => dropOldKeys(c, now())));
      }
    })().catch((err: unknown) => {
      log.warn({ err }, "matches upkeep failed");
    });
  }, UPKEEP_MS);
  for (const t of [resend, hourly]) t.unref();

  const stop = async (): Promise<void> => {
    for (const t of [resend, hourly]) clearInterval(t);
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
