/**
 * The dev-only cleanup of a test run (#1034, test harness H5; contracts/tournament.md, Dev only:
 * the test-run cleanup). Everything one Test Cup made goes: the tournament's own rows, and each
 * other module's through its own `/internal/<module>/dev/cleanup` (modules never touch each
 * other's data, AGENTS.md); then every module reports what it still holds of the run's ids. H1's
 * test-run command calls `cleanTestRun`; `test-cleanup-cli.ts` is its command line.
 */
import type { StreamStore } from "@canccu/kit";
import type { AppDeps } from "../http.js";
import { leaderboardChanged } from "../points.js";
import { deleteRunRows, ownResidue, removeRunFiles, removeRunSessions } from "./own.js";
import { type TestScope, gatherScope } from "./scope.js";

export class Refused extends Error {}

/** One module's two dev-only paths (clients.ts). */
export interface ModuleCleaner {
  cleanup(
    tenant: string,
    scope: TestScope,
  ): Promise<{ removed: Record<string, number>; override_ids?: string[] }>;
  residue(tenant: string, scope: TestScope): Promise<{ left: Record<string, number> }>;
}

/**
 * Moments first, to end the run's live stories (a champion replay would show a deleted winner)
 * and to name the overrides Screen copied; agenda after the sessions' `removed` events; matches
 * last, as the bot finds its rooms by the runs.
 */
export const CLEANUP_ORDER = ["moments", "agenda", "notify", "screen", "bot", "matches"] as const;

export type CleanupDeps = Pick<
  AppDeps,
  "db" | "outbox" | "matches" | "files" | "storage" | "log" | "now"
> & {
  streams: StreamStore;
  modules: Record<string, ModuleCleaner>;
  /** The wait before another pass (SETTLE_MS); tests make it 0. */
  settleMs?: number;
};

export interface CleanupReport {
  removed: Record<string, Record<string, number>>;
  left: Record<string, Record<string, number>>;
  failed: Record<string, string>;
  clean: boolean;
}

/** `clean`, or one line per count left and per module that failed. */
export function formatReport(r: CleanupReport): string {
  if (r.clean) return "clean";
  const lines = Object.entries(r.failed).map(([m, why]) => `${m}: failed: ${why}`);
  for (const [m, left] of Object.entries(r.left))
    for (const [name, n] of Object.entries(left)) lines.push(`${m}.${name}: ${n}`);
  return lines.join("\n");
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Moments kept the Test Cup's standings as the event's leaderboard and dropped them (#1084): the
 * default cup's go out again, as the crew's "show on the screens" sends them, so the screens show
 * the demo cup and not the simulated players. Answers how many were sent.
 */
async function restoreLeaderboard(deps: CleanupDeps): Promise<number> {
  const sent = await deps.db.tenant(async (c) => {
    const { rows } = await c.query(`SELECT id FROM tournament_tournaments WHERE is_default`);
    const id = (rows[0] as { id: string } | undefined)?.id;
    if (id === undefined) return 0;
    await leaderboardChanged(deps, c, id);
    return 1;
  });
  if (sent > 0) await deps.outbox.flush();
  return sent;
}

/**
 * The Test Cup's scope, refused for the event's default tournament and for one not named
 * `Test Cup …` (H1 names it so): a mistyped id must never take the Demo Game Cup. A cup already
 * gone is cleaned again from its ledger row, or refused when it has none.
 */
async function startRun(deps: CleanupDeps, tenant: string, id: string): Promise<TestScope> {
  return deps.db.tenant(async (c) => {
    const cup = (
      await c.query(`SELECT name, is_default FROM tournament_tournaments WHERE id = $1`, [id])
    ).rows[0] as { name: string; is_default: boolean } | undefined;
    const row = (
      await c.query(`SELECT scope FROM tournament_test_cleanups WHERE tournament_id = $1`, [id])
    ).rows[0] as { scope: TestScope } | undefined;
    if (cup === undefined && row === undefined)
      throw new Refused(`there is no tournament ${id} and no earlier cleanup of it: nothing changed`); // prettier-ignore
    if (cup !== undefined && (cup.is_default || !cup.name.startsWith("Test Cup")))
      throw new Refused(`${id} is not a Test Cup: nothing changed`);
    const scope = await gatherScope(c, deps.streams, tenant, id, row?.scope ?? null);
    await c.query(
      `INSERT INTO tournament_test_cleanups (tournament_id, scope, started_at) VALUES ($1, $2, $3)
       ON CONFLICT (tenant_id, tournament_id) DO UPDATE SET scope = $2, finished_at = NULL`,
      [id, JSON.stringify(scope), deps.now()],
    );
    return scope;
  });
}

/** Each named module's cleanup, its counts added to the report's; the scope with their overrides. */
async function cleanModules(
  deps: CleanupDeps,
  tenant: string,
  scope: TestScope,
  report: CleanupReport,
  modules: readonly string[],
): Promise<TestScope> {
  for (const module of modules) {
    const cleaner = deps.modules[module];
    if (cleaner === undefined) continue;
    try {
      const answer = await cleaner.cleanup(tenant, scope);
      const sum = { ...report.removed[module] };
      for (const [name, n] of Object.entries(answer.removed)) sum[name] = (sum[name] ?? 0) + n;
      report.removed[module] = sum;
      if (answer.override_ids !== undefined) {
        scope = { ...scope, override_ids: [...new Set([...scope.override_ids, ...answer.override_ids])] }; // prettier-ignore
      }
    } catch (e) {
      report.failed[module] = message(e);
    }
  }
  return scope;
}

/** What each named module still holds of the run, into the report's `left`. */
async function moduleResidue(
  deps: CleanupDeps,
  tenant: string,
  scope: TestScope,
  report: CleanupReport,
  modules: readonly string[],
): Promise<void> {
  for (const module of modules) {
    const cleaner = deps.modules[module];
    if (cleaner === undefined || module in report.failed) continue;
    try {
      const { left } = await cleaner.residue(tenant, scope);
      if (Object.keys(left).length > 0) report.left[module] = left;
    } catch (e) {
      report.failed[module] = message(e);
    }
  }
}

/**
 * Modules act on the run after their cleanup answered: moments' tick fires a story of a Test Cup
 * item from its copy of the agenda until agenda's removal reaches it (#1127). What a module makes
 * meanwhile goes in another pass, a moment later; a filter its cleanup lacks still shows after the
 * last, so the report stays honest.
 */
const SETTLE_PASSES = 3;
const SETTLE_MS = 1000;

export async function cleanTestRun(
  deps: CleanupDeps,
  tenant: string,
  tournamentId: string,
): Promise<CleanupReport> {
  let scope = await startRun(deps, tenant, tournamentId);
  const report: CleanupReport = { removed: {}, left: {}, failed: {}, clean: false };
  const own = {
    files: await removeRunFiles(deps, scope),
    tournament_sessions: await removeRunSessions(deps, tenant, scope),
  };
  scope = await cleanModules(deps, tenant, scope, report, CLEANUP_ORDER);
  report.removed.tournament = { ...own, ...(await deleteRunRows(deps, scope)) };
  const ownLeft = await ownResidue(deps, scope);
  if (Object.keys(ownLeft).length > 0) report.left.tournament = ownLeft;
  await moduleResidue(deps, tenant, scope, report, CLEANUP_ORDER);
  for (let pass = 0; pass < SETTLE_PASSES; pass++) {
    const again: string[] = CLEANUP_ORDER.filter((m) => m in report.left);
    if (again.length === 0) break;
    await new Promise((r) => setTimeout(r, deps.settleMs ?? SETTLE_MS));
    scope = await cleanModules(deps, tenant, scope, report, again);
    report.left = Object.fromEntries(Object.entries(report.left).filter(([m]) => !again.includes(m))); // prettier-ignore
    await moduleResidue(deps, tenant, scope, report, again);
  }
  if ((report.removed.moments?.leaderboard_source ?? 0) > 0) {
    const sent = await restoreLeaderboard(deps);
    if (sent > 0) report.removed.tournament.leaderboard_sent = sent;
  }
  report.clean = Object.keys(report.left).length === 0 && Object.keys(report.failed).length === 0;
  await deps.db.tenant((c) =>
    c.query(
      `UPDATE tournament_test_cleanups SET scope = $2, finished_at = $3 WHERE tournament_id = $1`,
      [tournamentId, JSON.stringify(scope), report.clean ? deps.now() : null],
    ),
  );
  return report;
}
