/**
 * `docker compose exec tournament node dist/dev-seed-cli.js`: the dev server's demo cup
 * (dev-seed.ts). Refused before anything connects outside dev mode.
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
  loadConfig,
  serviceKeyFromEnv,
  withTenant,
} from "@canccu/kit";
import { poolDb } from "./db.js";
import { Refused, demoCup, seedDemoCup } from "./dev-seed.js";
import { httpMatches } from "./matches-client.js";

async function run(): Promise<string[]> {
  const config = loadConfig();
  if (config.version !== "dev")
    throw new Refused(`CANCCU_VERSION is ${config.version}, not dev: nothing changed`);
  const need = ["CANCCU_DATABASE_URL", "CANCCU_TENANTS_URL", "CANCCU_MATCHES_URL"];
  const missing = need.filter((n) => !process.env[n]);
  if (missing.length > 0) throw new Error(`missing environment variable(s): ${missing.join(", ")}`);
  const cup = await demoCup(process.env.CANCCU_DEMO_EVENT_DIR ?? "/repo/events/demo");
  const service = new ServiceIdentity({ module: config.module, key: serviceKeyFromEnv() });
  const tenants = new TenantResolver({ tenantsUrl: process.env.CANCCU_TENANTS_URL ?? "", service });
  const event = await tenants.byId(DEMO_TENANT);
  if (event === null) throw new Refused("there is no demo event: nothing changed");
  const pool = new pg.Pool({ connectionString: process.env.CANCCU_DATABASE_URL });
  try {
    const log = createLogger(config.module);
    const db = poolDb(pool);
    const bus = new Bus(ValkeyStreamStore.fromUrl(config.valkeyUrl), config.module, log);
    const deps = {
      db,
      outbox: new Outbox(bus, db, { log }),
      matches: httpMatches(process.env.CANCCU_MATCHES_URL ?? "", service),
      now: () => new Date(),
    };
    return await withTenant(DEMO_TENANT, () =>
      seedDemoCup(deps, DEMO_TENANT, cup, event.time_zone),
    );
  } finally {
    await pool.end();
  }
}

if (process.argv.length > 2) {
  process.stderr.write("usage: node dist/dev-seed-cli.js\n");
  process.exit(2);
}
run().then(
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
