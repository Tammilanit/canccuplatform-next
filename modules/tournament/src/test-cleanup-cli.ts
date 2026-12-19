/**
 * `docker compose exec tournament node dist/test-cleanup-cli.js <tournament id> [--tenant <id>]`:
 * the dev-only cleanup of a test run (test-cleanup/run.ts, #1034). Refused before anything
 * connects outside dev mode. Prints `clean`, or what is left; exits 1 unless clean.
 */
import pg from "pg";
import {
  Bus,
  DEMO_TENANT,
  Outbox,
  ServiceIdentity,
  ValkeyStreamStore,
  createLogger,
  eventFiles,
  loadConfig,
  serviceKeyFromEnv,
  tenantsStorage,
  withTenant,
} from "@lanstage/kit";
import { poolDb } from "./db.js";
import { httpMatches } from "./matches-client.js";
import { moduleCleaner } from "./test-cleanup/clients.js";
import { CLEANUP_ORDER, Refused, cleanTestRun, formatReport } from "./test-cleanup/run.js";

const urlOf = (module: string) =>
  process.env[`LANSTAGE_${module.toUpperCase()}_URL`] ?? `http://${module}:8080`;

async function run(tournamentId: string, tenant: string): Promise<boolean> {
  const config = loadConfig();
  if (config.version !== "dev")
    throw new Refused(`LANSTAGE_VERSION is ${config.version}, not dev: nothing changed`);
  const need = ["LANSTAGE_DATABASE_URL", "LANSTAGE_TENANTS_URL"];
  const missing = need.filter((n) => !process.env[n]);
  if (missing.length > 0) throw new Error(`missing environment variable(s): ${missing.join(", ")}`);
  const service = new ServiceIdentity({ module: config.module, key: serviceKeyFromEnv() });
  const tenantsUrl = process.env.LANSTAGE_TENANTS_URL ?? "";
  const pool = new pg.Pool({ connectionString: process.env.LANSTAGE_DATABASE_URL });
  try {
    const log = createLogger(config.module);
    const db = poolDb(pool);
    const streams = ValkeyStreamStore.fromUrl(config.valkeyUrl);
    const deps = {
      db,
      log,
      streams,
      outbox: new Outbox(new Bus(streams, config.module, log), db, { log }),
      matches: httpMatches(urlOf("matches"), service),
      files: eventFiles(tenantsUrl, service, { root: "/files", log }),
      storage: tenantsStorage(tenantsUrl, service),
      now: () => new Date(),
      modules: Object.fromEntries(
        CLEANUP_ORDER.map((m) => [m, moduleCleaner(m, urlOf(m), service)]),
      ),
    };
    const report = await withTenant(tenant, () => cleanTestRun(deps, tenant, tournamentId));
    process.stdout.write(`${formatReport(report)}\n`);
    return report.clean;
  } finally {
    await pool.end();
  }
}

const args = process.argv.slice(2);
const at = args.indexOf("--tenant");
const tenant = at >= 0 ? args[at + 1] : DEMO_TENANT;
const rest = at >= 0 ? args.filter((_, i) => i !== at && i !== at + 1) : args;
if (rest.length !== 1 || tenant === undefined) {
  process.stderr.write("usage: node dist/test-cleanup-cli.js <tournament id> [--tenant <id>]\n");
  process.exit(2);
}
run(rest[0] ?? "", tenant).then(
  // The Valkey connection would keep the process alive.
  (clean) => process.exit(clean ? 0 : 1),
  (err: unknown) => {
    const refused = err instanceof Refused;
    process.stderr.write(`${refused ? "refused: " : "error: "}${(err as Error).message}\n`);
    process.exit(1);
  },
);
