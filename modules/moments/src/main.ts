/** Start moments: config, migrations as the migration role, then serve as the app role. */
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
} from "@lanstage/kit";
import { buildApp } from "./app.js";
import { tenantsAudit } from "./audit.js";
import {
  TENANT_STREAMS,
  handlePlatformEvent,
  handleTenantEvent,
  handleZoneReplay,
} from "./consumer.js";
import { APP_ROLE, MIGRATIONS_DIR, poolDb } from "./db.js";
import { Engine } from "./engine.js";
import { ValkeyCounters } from "./cues/counters.js";
import { screenClient } from "./cues/screen.js";
import { httpFinals } from "./finals-read.js";
import { Cues } from "./cues/service.js";
import { SceneTicker, StatusTicker, TICK_MS, tickAll, upkeep } from "./tick.js";
import { httpAgenda, httpKinds, timeZones } from "./agenda.js";
import { registerTopic } from "./announce/topic.js";
import { languageReader } from "./language.js";
import { shutdown } from "./shutdown.js";
import { MomentsSwitch } from "./switch.js";

const PORT = 8080;
/** pg_advisory_lock key of the moments migrations; each module has its own. */
const MIGRATION_LOCK = 0x70e11;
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
      ledger: "moments_migrations",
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
  // Each subscription blocks in XREAD for up to 5 s, so each has a connection of its own, as
  // Screen's do: on a shared one, a read waited behind the others' blocks and an event was
  // handled 5 to 14 s late (#803). The health check's PING and the outbox use `store`.
  const listenStores = [1, 2, 3, 4].map(() => ValkeyStreamStore.fromUrl(config.valkeyUrl));
  const [platformBus, tenantBus, replayBus, adminBus] = listenStores.map(
    (s) => new Bus(s, config.module, log),
  ) as [Bus, Bus, Bus, Bus];
  const tenantsUrl = env("LANSTAGE_TENANTS_URL");
  const superadminHost = process.env.LANSTAGE_SUPERADMIN_HOSTNAME || undefined;
  const tenants = new TenantResolver({
    tenantsUrl,
    service,
    platformHosts: [process.env.LANSTAGE_SIGNIN_HOSTNAME, superadminHost].filter(
      (h): h is string => !!h,
    ),
    ...(process.env.LANSTAGE_IP_MODE === "demo" ? { ipMode: { version: config.version } } : {}),
  });
  const admin = new AdminClient(config.adminUrl);
  const rights = new RightsChecker(admin, { service });
  // Admin's own settings hold the event's language (contracts/admin.md), the language of what
  // Moments puts on the screens (#1606). Held per event and re-read on admin.settings.changed, so
  // what Moments sends after a change is in the new language; nothing is re-sent for it. The tick
  // waits for its first read, so it gets the tick's patience with another module (1.5 s).
  const adminSettings = new SettingsClient(
    new AdminClient(config.adminUrl, { timeoutMs: 1500 }),
    "admin",
    { service },
  );
  const db = poolDb(pool);
  const outbox = new Outbox(new Bus(store, config.module, log), db, { log });
  const counters = ValkeyCounters.fromUrl(config.valkeyUrl);
  const screen = screenClient(env("LANSTAGE_SCREEN_URL"), service);
  const cues = new Cues({ outbox, counters, screen });
  const engine = new Engine(outbox, cues, languageReader(adminSettings));
  const now = () => new Date();
  const agenda = httpAgenda(env("LANSTAGE_AGENDA_URL"), service);
  const timeZoneOf = timeZones(tenants);
  const scenes = new SceneTicker();
  // A read that fails counts Food on, its default (contracts/flags.yaml).
  const foodOn = async (tenant: string) =>
    (await tenants.byId(tenant).catch(() => null))?.flags["pizza.enabled"] !== false;
  // "Pizza is here"'s full screen is Screen's setting (#1184), which admin gives only to Screen, so
  // Screen tells it: read fresh at each arrival, a rare event; a failed read keeps the 5 minutes.
  const foodFullMinutes = (tenant: string) => screen.foodFullMinutes(tenant);
  const momentsSwitch = new MomentsSwitch((t) => tenants.byId(t));
  const momentsOn = (tenant: string) => momentsSwitch.on(tenant);
  // The Finals rules' times and truth are the bot's (#1723): read at each Finals news and every
  // 10 s while a Finals card runs or waits.
  const finalsNow = httpFinals(process.env.LANSTAGE_BOT_URL ?? "http://bot:8080", service);
  const consumer = { db, engine, flush: () => outbox.flush(), now, agenda, timeZoneOf, scenes, foodOn, foodFullMinutes, momentsOn, finalsNow }; // prettier-ignore
  const platformSub = platformBus.subscribe(["tenants", "admin"], async (event) => {
    if (event.source === "tenants") tenants.handleEvent(event);
    else rights.handleEvent(event);
    await handlePlatformEvent(consumer, event);
  });
  // admin.settings.changed comes on the event's own stream, not the platform one above (#1606).
  const adminSub = adminBus.subscribeTenants(["admin"], async (event) => {
    await adminSettings.handleEvent(event).catch((err: unknown) => {
      log.warn({ err }, "re-reading the event's language failed");
    });
  });
  // An event that has no stream yet at the scan at start (one made before this boot, first used
  // after it) is found at the next rescan: every 5 seconds, as Screen's, not the kit's 30, so its
  // first placements reach On air while its moments still run.
  const tenantSub = tenantBus.subscribeTenants(
    TENANT_STREAMS,
    (event) => {
      // `tenants.flags.changed` comes on the event's own stream, which the host cache does not
      // hear: the pages' requests see a flag change at once, not 30 seconds later. Food (#918)
      // needs none of it: `foodOn` asks `byId`, never cached, at each pizza event, a rare one.
      if (event.source === "tenants") {
        tenants.handleEvent(event);
        momentsSwitch.handleEvent(event);
      }
      return handleTenantEvent(consumer, event);
    },
    { rescanMs: 5000 },
  );
  const replaySub = replayBus.subscribeTenants(
    ["screen"],
    (event) => handleZoneReplay(consumer, event),
    {
      fromId: "0",
      rescanMs: 5000,
    },
  );

  const app = buildApp({
    db,
    engine,
    cues,
    screen,
    outbox,
    rights,
    tenants,
    audit: tenantsAudit(tenantsUrl, service),
    service,
    agenda,
    kinds: httpKinds(env("LANSTAGE_AGENDA_URL"), service),
    log,
    now,
    devTools: config.version === "dev",
    superadminHost,
    health: createHealth({
      module: config.module,
      version: config.version,
      checks: { valkey: valkeyCheck(store), postgres: postgresCheck(() => pool.query("SELECT 1")) },
    }),
  });
  await app.listen({ host: "0.0.0.0", port: PORT });
  log.info({ port: PORT, version: config.version }, "moments started");
  // Notify may start after Moments; the registration waits for it without holding the start up.
  void registerTopic(process.env.LANSTAGE_NOTIFY_URL ?? "http://notify:8080", service, { log });

  const statuses = new StatusTicker(async (t) => (await tenants.byId(t))?.status ?? null);
  // The tick owns every TTL and patience (E2); one pass at a time, never overlapping itself.
  let ticking = false;
  const tick = setInterval(() => {
    if (ticking) return;
    ticking = true;
    tickAll({ ...consumer, log, scenes, statuses, finals: new SceneTicker() })
      .catch((err: unknown) => {
        log.warn({ err }, "the moments tick failed");
      })
      .finally(() => (ticking = false));
  }, TICK_MS);
  const resend = setInterval(() => {
    outbox.flushAll().catch((err: unknown) => {
      log.warn({ err }, "sending the outbox failed");
    });
  }, OUTBOX_RETRY_MS);
  const hourly = setInterval(() => {
    upkeep(db, now()).catch((err: unknown) => {
      log.warn({ err }, "moments upkeep failed");
    });
  }, UPKEEP_MS);
  for (const t of [tick, resend, hourly]) t.unref();

  const stop = async (): Promise<void> => {
    await shutdown({
      timers: [tick, resend, hourly],
      app,
      loops: [platformSub, tenantSub, replaySub, adminSub].map((s) => () => s.close()),
      rest: [
        () => store.close(),
        ...listenStores.map((s) => () => s.close()),
        () => counters.close(),
        () => pool.end(),
      ],
      graceMs: 2000,
    });
    process.exit(0);
  };
  process.once("SIGTERM", () => void stop());
  process.once("SIGINT", () => void stop());
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
  process.exit(1);
});
