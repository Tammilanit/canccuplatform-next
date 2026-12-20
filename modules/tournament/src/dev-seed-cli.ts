/**
 * `docker compose exec tournament node dist/dev-seed-cli.js [--force]`: the dev server's demo cup
 * (dev-seed.ts); `--force` restores it over a change made by hand. Refused before anything
 * connects outside dev mode.
 */
import pg from "pg";
import {
  Bus,
  DEMO_TENANT,
  Outbox,
  ServiceIdentity,
  TenantResolver,
  ValkeyStreamStore,
  createLogger,
  eventFiles,
  loadConfig,
  serviceKeyFromEnv,
  tenantsStorage,
  withTenant,
} from "@lanstage/kit";
import { poolDb } from "./db.js";
import { Refused, demoCup, seedDemoCup } from "./dev-seed.js";
import { httpMatches } from "./matches-client.js";

const FILES_DIR = "/files";

async function run(force: boolean): Promise<string[]> {
  const config = loadConfig();
  if (config.version !== "dev")
    throw new Refused(`LANSTAGE_VERSION is ${config.version}, not dev: nothing changed`);
  const need = ["LANSTAGE_DATABASE_URL", "LANSTAGE_TENANTS_URL", "LANSTAGE_MATCHES_URL"];
  const missing = need.filter((n) => !process.env[n]);
  if (missing.length > 0) throw new Error(`missing environment variable(s): ${missing.join(", ")}`);
  const cup = await demoCup(process.env.LANSTAGE_DEMO_EVENT_DIR ?? "/repo/events/demo");
  const service = new ServiceIdentity({ module: config.module, key: serviceKeyFromEnv() });
  const tenantsUrl = process.env.LANSTAGE_TENANTS_URL ?? "";
  const tenants = new TenantResolver({ tenantsUrl, service });
  const event = await tenants.byId(DEMO_TENANT);
  if (event === null) throw new Refused("there is no demo event: nothing changed");
  const pool = new pg.Pool({ connectionString: process.env.LANSTAGE_DATABASE_URL });
  try {
    const log = createLogger(config.module);
    const db = poolDb(pool);
    const bus = new Bus(ValkeyStreamStore.fromUrl(config.valkeyUrl), config.module, log);
    const deps = {
      db,
      outbox: new Outbox(bus, db, { log }),
      matches: httpMatches(process.env.LANSTAGE_MATCHES_URL ?? "", service),
      now: () => new Date(),
      log,
      // A removed session's art copy goes from the files volume, as main.ts keeps it.
      filesDir: FILES_DIR,
      files: eventFiles(tenantsUrl, service, { root: FILES_DIR, log }),
      storage: tenantsStorage(tenantsUrl, service),
    };
    return await withTenant(DEMO_TENANT, () =>
      seedDemoCup(deps, DEMO_TENANT, cup, event.time_zone, force),
    );
  } finally {
    await pool.end();
  }
}

const args = process.argv.slice(2);
if (args.some((a) => a !== "--force")) {
  process.stderr.write("usage: node dist/dev-seed-cli.js [--force]\n");
  process.exit(2);
}
run(args.includes("--force")).then(
  (said) => {
    process.stdout.write(said.join("\n") + "\n");
    // The Valkey connection would keep the process alive.
    process.exit(0);
  },
  (err: unknown) => {
    const refused = err instanceof Refused;
    process.stderr.write(`${refused ? "refused: " : "error: "}${(err as Error).message}\n`);
    process.exit(1);
  },
);
