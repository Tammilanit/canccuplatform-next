/** Start the tournament: config, migrations as the migration role, then serve as the app role. */
import pg from "pg";
import {
  AdminClient,
  Bus,
  ConfigError,
  Outbox,
  RightsChecker,
  SecretBox,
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
  eventFiles,
  tenantsStorage,
  tenantsWithFiles,
  valkeyCheck,
  withTenant,
} from "@lanstage/kit";
import { anthropicReader } from "./anthropic-reader.js";
import { buildApp } from "./app.js";
import { processClips } from "./footage-clips.js";
import { ffmpeg } from "./footage-codec.js";
import { fetchLink } from "./footage-links.js";
import { tenantsAudit } from "./audit.js";
import { APP_ROLE, MIGRATIONS_DIR, poolDb } from "./db.js";
import type { Db } from "./db.js";
import { DevReader } from "./dev-reader.js";
import { dropSeen, handleMatchesEvent } from "./derive.js";
import { handleBotEvent } from "./where-to-go.js";
import { registerTopic } from "./topic.js";
import { fakeArt } from "./fake-art.js";
import { FakeReader } from "./fake-reader.js";
import type { AppDeps } from "./http.js";
import { dropOldKeys } from "./idempotency.js";
import { httpGames } from "./games.js";
import { httpMatches } from "./matches-client.js";
import { everySessionIsMember, tenantsPeople, tenantsSeries } from "./people.js";
import { eachTenant } from "./each-tenant.js";
import { sweepFiles } from "./file-drops.js";
import { runSchedule } from "./schedule.js";
import { tickTestRun } from "./test-run/driver.js";
import { httpAdminDev } from "./test-run/people.js";

const PORT = 8080;
/** pg_advisory_lock key of the tournament migrations; each module has its own. */
const MIGRATION_LOCK = 0x70a7e;
const OUTBOX_RETRY_MS = 2000;
/** Sign-up opens and closes on the minute; a tick this often keeps the screens on time. */
const SCHEDULE_MS = 15_000;
const UPKEEP_MS = 3_600_000;
/** The test run steps a match a tick at a time: often enough for its fast speed. */
const TEST_RUN_MS = 5_000;
const FILES_DIR = "/files";

/** The bytes of deploy/compose.yml's stand-in key: anything sealed with it is readable by all. */
const PLACEHOLDER_KEY = Buffer.from("lanstage-local-only-secretkey-32");

/**
 * The secrets key that seals the reader's provider key, or null without one (no key can then be
 * set, and the reader stays off). The Compose stand-in runs only in a dev version, as in pizza.
 */
function secretsFromEnv(version: string): SecretBox | null {
  if (!process.env.LANSTAGE_SECRETS_KEY?.trim()) return null;
  const box = SecretBox.fromEnv();
  const raw = process.env.LANSTAGE_SECRETS_KEY.split(":")[1] ?? "";
  if (Buffer.from(raw, "base64").equals(PLACEHOLDER_KEY) && version !== "dev")
    throw new ConfigError(
      "LANSTAGE_SECRETS_KEY is the local-only placeholder outside a dev version",
    );
  return box;
}

/**
 * The score-screen reader, dev versions aside: `demo` (CI's stack) always answers the demo cup's
 * screen, so no run calls the provider; `fake` (the dev server) is the dev reader, which reads the
 * test run's drawn shots and hands any other picture to the real reader (dev-reader.ts).
 */
function readerOf(version: string, db: Db): Pick<AppDeps, "readerFor" | "devReader"> {
  const mode = version === "dev" ? process.env.LANSTAGE_TOURNAMENT_READER : undefined;
  if (mode === "demo") return { readerFor: new FakeReader().for };
  if (mode !== "fake") return { readerFor: anthropicReader };
  const devReader = new DevReader(db, anthropicReader);
  return { readerFor: devReader.for, devReader };
}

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
  const databaseUrl = env("LANSTAGE_DATABASE_URL");
  const tenantsUrl = env("LANSTAGE_TENANTS_URL");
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
    tenantsUrl,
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
  const deps: AppDeps = {
    db,
    outbox,
    rights,
    tenants,
    service,
    log,
    now,
    matches: httpMatches(env("LANSTAGE_MATCHES_URL"), service),
    // Unset until the games module is deployed: the catalogue is then empty and games go by name.
    // CI's stack finds and reads game art with the fake: no run asks Steam.
    games:
      process.env.LANSTAGE_TOURNAMENT_ART === "fake" && config.version === "dev"
        ? fakeArt(httpGames(process.env.LANSTAGE_GAMES_URL ?? "", service))
        : httpGames(process.env.LANSTAGE_GAMES_URL ?? "", service),
    people: tenantsPeople(tenantsUrl, service),
    members: everySessionIsMember,
    filesDir: FILES_DIR,
    files: eventFiles(tenantsUrl, service, { root: FILES_DIR, log }),
    storage: tenantsStorage(tenantsUrl, service),
    series: tenantsSeries(tenantsUrl),
    secrets: secretsFromEnv(config.version),
    ...readerOf(config.version, db),
    audit: tenantsAudit(tenantsUrl, service),
    codec: ffmpeg,
    fetchLink,
    language: (tenant: string) =>
      withTenant(tenant, async () => {
        await adminSettings.ensure();
        return String(adminSettings.get("language", "en"));
      }),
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
  listener.subscribeTenants(["admin"], (event) => adminSettings.handleEvent(event));
  // The bot's answers to the runs' moves: who was not in voice at Announce (where-to-go.ts).
  listener.subscribeTenants(["bot"], (event) => handleBotEvent(deps, event));

  // Without it Notify knows no `tournament` topic: no last call, no "where to go" (#948).
  void registerTopic(process.env.LANSTAGE_NOTIFY_URL ?? "http://notify:8080", service, { log });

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
      await eachTenant(await served(), log, "the tournament schedule failed", (tenant) =>
        runSchedule(deps, tenant),
      );
    })().catch((err: unknown) => {
      log.warn({ err }, "the tournament schedule failed");
    });
  }, SCHEDULE_MS);
  const hourly = setInterval(() => {
    void (async () => {
      await eachTenant(await served(), log, "tournament upkeep failed", (tenant) =>
        withTenant(tenant, () =>
          db.tenant(async (c) => {
            await dropOldKeys(c, now());
            await dropSeen(c, now());
          }),
        ),
      );
      // Replaced, deleted and orphaned pictures, after their commit (file-drops.ts).
      await eachTenant(
        await served(),
        log,
        "dropping the tournament's old files failed",
        (tenant) => withTenant(tenant, () => sweepFiles(deps)),
      );
      // An offer lost while tenants was down leaves a picture on the platform: offer them all
      // again (the same file again changes nothing, contracts/tenants.md, Event storage).
      const withFiles = await tenantsWithFiles(FILES_DIR, "tournament");
      await eachTenant(withFiles, log, "offering the tournament's files again failed", (tenant) =>
        withTenant(tenant, () => deps.files.reofferAll()),
      );
    })().catch((err: unknown) => {
      log.warn({ err }, "tournament upkeep failed");
    });
  }, UPKEEP_MS);
  // The codec step (footage-clips.ts): one run at a time, so a long conversion never piles up.
  let converting = false;
  const clips = setInterval(() => {
    if (converting) return;
    converting = true;
    void (async () => {
      await eachTenant(await served(), log, "the clips' codec step failed", (tenant) =>
        processClips(deps, tenant),
      );
    })()
      .catch((err: unknown) => {
        log.warn({ err }, "the clips' codec step failed");
      })
      .finally(() => {
        converting = false;
      });
  }, SCHEDULE_MS);
  // The dev-only test run's driver (#1041): never started outside dev, so its table stays empty.
  let driving = false;
  const testRun = setInterval(() => {
    if (config.version !== "dev" || driving) return;
    driving = true;
    const d = { deps, admin: httpAdminDev(config.adminUrl, service), app };
    void (async () => {
      await eachTenant(await served(), log, "the test run's driver failed", (tenant) =>
        tickTestRun(d, tenant),
      );
    })()
      .catch((err: unknown) => {
        log.warn({ err }, "the test run's driver failed");
      })
      .finally(() => {
        driving = false;
      });
  }, TEST_RUN_MS);
  for (const t of [resend, schedule, hourly, clips, testRun]) t.unref();

  const stop = async (): Promise<void> => {
    for (const t of [resend, schedule, hourly, clips, testRun]) clearInterval(t);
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
