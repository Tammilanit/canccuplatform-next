/** Start games: config, migrations as the migration role, then serve as the app role. */
import pg from "pg";
import sharp from "sharp";
import { pictures, readArtLink } from "@lanstage/kit/art";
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
  FILES_ROOT,
  createHealth,
  createLogger,
  httpStatus,
  resolveHost,
  tenantsStorage,
  withTenant,
  loadConfig,
  postgresCheck,
  runMigrations,
  serviceKeyFromEnv,
  valkeyCheck,
} from "@lanstage/kit";
import { buildApp } from "./app.js";
import { sweepArt } from "./art.js";
import { tenantsAudit } from "./audit.js";
import { httpPerson } from "./person.js";
import { ValkeyCache } from "./cache.js";
import { handleBotEvent, handlePlatformEvent, handleTenantEvent } from "./consumer.js";
import { APP_ROLE, MIGRATIONS_DIR, poolDb } from "./db.js";
import { everySessionIsMember } from "./http.js";
import { discordSource, fileArt, fileSource } from "./list.js";
import { httpReads } from "./reads.js";
import { REFRESH_MS, RETRY_MS, refresh } from "./refresh.js";
import { ruleOf } from "./surges.js";
import { registerTopic } from "./topic.js";
import { runWikiChecks } from "./wiki-check.js";

const PORT = 8080;
/** pg_advisory_lock key of the games migrations; each module has its own. */
const MIGRATION_LOCK = 0x6a3e5;
const OUTBOX_RETRY_MS = 2000;
/** How often the art sweep and the wiki check look for work (a check runs daily per event). */
const ART_SWEEP_MS = 60_000;
const WIKI_TICK_MS = 5 * 60_000;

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
      ledger: "games_migrations",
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
  const cache = ValkeyCache.fromUrl(config.valkeyUrl);
  const tenantsUrl = env("LANSTAGE_TENANTS_URL");
  const platformHosts = [
    process.env.LANSTAGE_SIGNIN_HOSTNAME,
    process.env.LANSTAGE_SUPERADMIN_HOSTNAME,
  ].filter((h): h is string => !!h);
  const tenants = new TenantResolver({
    tenantsUrl,
    service,
    platformHosts,
    ...(process.env.LANSTAGE_IP_MODE === "demo" ? { ipMode: { version: config.version } } : {}),
  });
  const rights = new RightsChecker(new AdminClient(config.adminUrl), { service });
  const settings = new SettingsClient(new AdminClient(config.adminUrl), config.module, { service });
  // Admin's own settings hold the event's language, the one module's settings another may read.
  const adminSettings = new SettingsClient(new AdminClient(config.adminUrl), "admin", { service });
  const db = poolDb(pool);
  const outbox = new Outbox(new Bus(store, config.module, log), db, { log });
  const now = () => new Date();
  // The demo's stand-in for Discord's list (O5): CI's stack never fetches the real one.
  const listFile = process.env.LANSTAGE_GAMES_LIST_FILE;
  const source = listFile ? fileSource(listFile) : discordSource();
  const botUrl = process.env.LANSTAGE_BOT_URL ?? "http://bot:8080";
  const notifyUrl = process.env.LANSTAGE_NOTIFY_URL ?? "http://notify:8080";
  const deps = {
    db,
    outbox,
    admin: new AdminClient(config.adminUrl),
    rights,
    tenants,
    service,
    audit: tenantsAudit(tenantsUrl, service),
    reads: httpReads({ botUrl, notifyUrl, service, log }),
    person: httpPerson({ botUrl, notifyUrl, log }),
    cache,
    files: { dir: FILES_ROOT, storage: tenantsStorage(tenantsUrl, service) },
    art: {
      // A stand-in stack never reaches out (and CI never does): its art is the demo's own.
      fetch: listFile ? fileArt(listFile) : readArtLink,
      pictures: pictures(sharp),
    },
    outbound: {
      resolve: resolveHost,
      status: httpStatus,
      refusedHosts: platformHosts,
      sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
    },
    members: everySessionIsMember,
    shotStates: process.env.LANSTAGE_GAMES_SHOT_STATES === "1",
    surgeRule: (tenant: string) =>
      withTenant(tenant, async () => {
        await settings.ensure();
        return ruleOf((key, fallback) => settings.get(key, fallback));
      }),
    language: (tenant: string) =>
      withTenant(tenant, async () => {
        await adminSettings.ensure();
        return String(adminSettings.get("language", "en"));
      }),
    log,
    now,
    health: createHealth({
      module: config.module,
      version: config.version,
      checks: { valkey: valkeyCheck(store), postgres: postgresCheck(() => pool.query("SELECT 1")) },
    }),
  };
  listener.subscribe(["tenants", "admin"], async (event) => {
    if (event.source === "tenants") {
      tenants.handleEvent(event);
      await handlePlatformEvent(deps, event);
    } else rights.handleEvent(event);
  });
  listener.subscribeTenants(["tenants", "bot", "admin"], async (event) => {
    if (event.source === "bot") await handleBotEvent(deps, event);
    else if (event.source === "admin") {
      await settings.handleEvent(event);
      await adminSettings.handleEvent(event);
    } else await handleTenantEvent(deps, event);
  });

  const app = buildApp(deps);
  await app.listen({ host: "0.0.0.0", port: PORT });
  log.info({ port: PORT, version: config.version }, "games started");

  const resend = setInterval(() => {
    outbox.flushAll().catch((err: unknown) => {
      log.warn({ err }, "sending the outbox failed");
    });
  }, OUTBOX_RETRY_MS);
  let next: NodeJS.Timeout | undefined;
  const runRefresh = async (): Promise<void> => {
    let wait = REFRESH_MS;
    try {
      const r = await refresh(deps, source);
      if (r.ok) log.info({ version: r.version, changed: r.changed }, "Discord's list refreshed");
      else {
        log.warn({ error: r.error }, "Discord's list not refreshed: the last good list stays");
        wait = RETRY_MS;
      }
    } catch (err) {
      log.warn({ err }, "Discord's list not refreshed: the last good list stays");
      wait = RETRY_MS;
    }
    next = setTimeout(() => void runRefresh(), wait);
    next.unref();
  };
  // Without it Notify knows no `game` topic: a follow has nothing to deliver.
  void registerTopic(process.env.LANSTAGE_NOTIFY_URL ?? "http://notify:8080", service, { log });
  // At once: a new install has no list until the first refresh.
  void runRefresh();
  resend.unref();

  // One round at a time: a slow source or wiki never stacks rounds up.
  const every = (ms: number, round: () => Promise<void>): NodeJS.Timeout => {
    let busy = false;
    const timer = setInterval(() => {
      if (busy) return;
      busy = true;
      round()
        .catch((err: unknown) => {
          log.warn({ err }, "a games round failed");
        })
        .finally(() => {
          busy = false;
        });
    }, ms);
    timer.unref();
    return timer;
  };
  const artTimer = every(ART_SWEEP_MS, async () => {
    const { rows } = await db.global((c) => c.query(`SELECT tenant_id FROM games_tenants`, []));
    for (const { tenant_id } of rows as { tenant_id: string }[]) {
      await withTenant(tenant_id, () => sweepArt(deps)).catch((err: unknown) => {
        log.warn({ err, tenant: tenant_id }, "the art sweep failed");
      });
    }
  });
  const wikiTimer = every(WIKI_TICK_MS, () => runWikiChecks(deps));

  const stop = async (): Promise<void> => {
    clearInterval(resend);
    clearInterval(artTimer);
    clearInterval(wikiTimer);
    if (next !== undefined) clearTimeout(next);
    await app.close();
    // A dependency that is down may never answer; do not let it hold the exit.
    const grace = new Promise((resolve) => setTimeout(resolve, 2000).unref());
    await Promise.race([
      Promise.allSettled([store.close(), listenStore.close(), cache.close(), pool.end()]),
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
