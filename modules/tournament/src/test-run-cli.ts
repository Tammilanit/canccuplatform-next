/**
 * `docker compose exec -T tournament node dist/test-run-cli.js <command> [--tenant <id>]`: the
 * dev-only test run (#1041, contracts/tournament.md, Dev only: the test run). Refused before
 * anything connects outside dev mode. The driver in the module's own process runs the slot; this
 * command writes and reads the run's row, and cleans up through #1034's cleanup.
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
import { httpMatches } from "./matches-client.js";
import { moduleCleaner } from "./test-cleanup/clients.js";
import { CLEANUP_ORDER, Refused, cleanTestRun, formatReport } from "./test-cleanup/run.js";
import {
  type CommandDeps,
  Usage,
  cleanupCommand,
  nextCommand,
  pauseCommand,
  resumeCommand,
  startCommand,
  waitForSetUp,
} from "./test-run/commands.js";
import { httpAdminDev } from "./test-run/people.js";
import { statusText } from "./test-run/status.js";

const USAGE = `usage: node dist/test-run-cli.js <command> [--tenant <id>]
  start --scenario S1|S2|S3|S4 [--phase <phase>] [--crew me|sim] [--me <user id>] [--speed normal|fast]
  status | next | pause | resume | cleanup [--run <id>] [--force]`;

const urlOf = (module: string) =>
  process.env[`LANSTAGE_${module.toUpperCase()}_URL`] ?? `http://${module}:8080`;

/** `--name value` pairs after the command, and the `--force` flag. */
function options(args: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i] ?? "";
    if (k === "--force") {
      out.force = "yes";
      i -= 1;
      continue;
    }
    const v = args[i + 1];
    if (!k.startsWith("--") || v === undefined) throw new Usage(`unexpected ${k}`);
    out[k.slice(2)] = v;
  }
  return out;
}

const LINKS = (t: string) => [
  `/tournament/crew?t=${t}`,
  `/tournament/crew/new?t=${t}`,
  `/tournament/crew/standings?t=${t}`,
  "/tournament/",
  "/notify/play",
];

async function run(command: string, o: Record<string, string>): Promise<boolean> {
  const config = loadConfig();
  if (config.version !== "dev")
    throw new Refused(`LANSTAGE_VERSION is ${config.version}, not dev: nothing changed`);
  const need = ["LANSTAGE_DATABASE_URL", "LANSTAGE_TENANTS_URL"];
  const missing = need.filter((n) => !process.env[n]);
  if (missing.length > 0) throw new Error(`missing environment variable(s): ${missing.join(", ")}`);
  const tenant = o.tenant ?? DEMO_TENANT;
  const service = new ServiceIdentity({ module: config.module, key: serviceKeyFromEnv() });
  const tenantsUrl = process.env.LANSTAGE_TENANTS_URL ?? "";
  const pool = new pg.Pool({ connectionString: process.env.LANSTAGE_DATABASE_URL });
  const db = poolDb(pool);
  const out = (s: string) => process.stdout.write(`${s}\n`);
  try {
    const admin = httpAdminDev(config.adminUrl, service);
    const d: CommandDeps = {
      db,
      now: () => new Date(),
      admin,
      cleanup: async (t, tournamentId) => {
        const log = createLogger(config.module);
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
        const report = await withTenant(t, () => cleanTestRun(deps, t, tournamentId));
        return { text: formatReport(report), clean: report.clean };
      },
    };
    if (command === "start") {
      const started = await startCommand(d, tenant, {
        scenario: o.scenario ?? "",
        phase: o.phase ?? null,
        crew: o.crew ?? "me",
        me: o.me ?? null,
        speed: o.speed ?? "normal",
      });
      out(`run ${started.id}: setting up (the module's driver does it; up to 5 minutes)…`);
      const r = await waitForSetUp(d, tenant, started.id, { timeoutMs: 300_000, pollMs: 2000 });
      if (r.error !== null) out(`the set-up stumbled (it retries): ${r.error}`);
      const host = (await new TenantResolver({ tenantsUrl, service }).byId(tenant))
        ?.primary_hostname;
      out(`Test Cup ${r.tournament_id} (Test Cup ${r.id})`);
      for (const l of LINKS(r.tournament_id)) out(`  https://${host ?? "<the event's hostname>"}${l}`); // prettier-ignore
      out("follow it with: status");
      return true;
    }
    if (command === "status") out(await statusText(db, tenant, new Date()));
    else if (command === "next")
      out(`next: run ${(await nextCommand(d, tenant)).id}: the simulator takes the current step on its next tick`); // prettier-ignore
    else if (command === "pause") out(`run ${(await pauseCommand(d, tenant)).id}: paused`);
    else if (command === "resume") out(`run ${(await resumeCommand(d, tenant)).id}: running`);
    else if (command === "cleanup") {
      const r = await cleanupCommand(d, tenant, o.run ?? null, o.force === "yes");
      out(r.text);
      return r.clean;
    } else throw new Usage(`unknown command ${command}`);
    return true;
  } finally {
    await pool.end();
  }
}

const [command = "", ...rest] = process.argv.slice(2);
let parsed: Record<string, string>;
try {
  parsed = options(rest);
} catch (err) {
  process.stderr.write(`${(err as Error).message}\n${USAGE}\n`);
  process.exit(2);
}
run(command, parsed).then(
  // The Valkey connection would keep the process alive.
  (ok) => process.exit(ok ? 0 : 1),
  (err: unknown) => {
    if (err instanceof Usage) {
      process.stderr.write(`${err.message}\n${USAGE}\n`);
      process.exit(2);
    }
    const refused = err instanceof Refused;
    process.stderr.write(`${refused ? "refused: " : "error: "}${(err as Error).message}\n`);
    process.exit(1);
  },
);
