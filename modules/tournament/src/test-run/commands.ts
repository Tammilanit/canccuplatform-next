/**
 * The test-run command's verbs (#1041, contracts/tournament.md, Dev only: the test run). `start`
 * only writes the run's row: the driver in the module's process does the set-up and the slot,
 * and `start` waits for the set-up to print the links. Every other verb is quick.
 */
import { randomInt } from "node:crypto";
import { type SqlClient, withTenant } from "@lanstage/kit";
import type { Db } from "../db.js";
import { Refused } from "../test-cleanup/run.js";
import type { AdminDev } from "./people.js";
import { scenarioOf } from "./scenarios.js";
import {
  type Scenario,
  type TestRun,
  activeRun,
  insertRun,
  lockActiveRun,
  pauseRun,
  resumeRun,
  runById,
  saveRun,
} from "./store.js";
import { FINAL_PHASES, PHASES, type Phase } from "./tiny.js";

export interface StartArgs {
  scenario: string;
  phase: string | null;
  crew: string;
  me: string | null;
  speed: string;
}

export interface CommandDeps {
  db: Db;
  now: () => Date;
  admin: AdminDev;
  /** #1034's cleanup of a Test Cup: `formatReport`'s text, and whether it said clean. */
  cleanup(tenant: string, tournamentId: string): Promise<{ text: string; clean: boolean }>;
}

export class Usage extends Error {}

const inTenant = <T>(d: CommandDeps, tenant: string, fn: (c: SqlClient) => Promise<T>) =>
  withTenant(tenant, () => d.db.tenant(fn));

/** 6 lower-case letters and digits: admin's run name, and the Test Cup's. */
const newRunId = (): string =>
  Array.from({ length: 6 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[randomInt(36)]).join("");

export function checkStart(a: StartArgs): void {
  if (!["S1", "S2", "S3", "S4"].includes(a.scenario)) throw new Usage("--scenario S1|S2|S3|S4");
  if (a.scenario === "S4" && !PHASES.includes(a.phase as Phase))
    throw new Usage(`S4 needs --phase ${PHASES.join("|")}`);
  if (a.scenario !== "S4" && a.phase !== null) throw new Usage("--phase is for S4 only");
  if (!["me", "sim"].includes(a.crew)) throw new Usage("--crew me|sim");
  if (!["normal", "fast"].includes(a.speed)) throw new Usage("--speed normal|fast");
  if (a.crew === "me" && a.me === null) throw new Usage("--crew me needs --me <your user id>");
}

/**
 * A run that plays a final needs the screens to itself: another final not finished or cancelled
 * (the demo cup's) would win the hero's phases.
 */
async function noOtherFinal(c: SqlClient): Promise<void> {
  const r = await c.query(
    `SELECT COALESCE(NULLIF(s.label, ''), s.game_name) AS label, t.name FROM tournament_sessions s JOIN tournament_tournaments t ON t.id = s.tournament_id
     WHERE s.is_final AND s.status NOT IN ('finished', 'cancelled') LIMIT 1`,
  );
  const open = r.rows[0] as { label: string; name: string } | undefined;
  if (open !== undefined)
    throw new Refused(
      `${open.name}'s ${open.label} is open: cancel it by hand on the crew page first, so the screens use the Test Cup's final`, // prettier-ignore
    );
}

export async function startCommand(d: CommandDeps, tenant: string, a: StartArgs): Promise<TestRun> {
  checkStart(a);
  const run: TestRun = {
    id: newRunId(),
    tournament_id: "",
    scenario: a.scenario as Scenario,
    phase: a.phase,
    crew: a.crew as "me" | "sim",
    me: a.me,
    speed: a.speed as "normal" | "fast",
    state: "running",
    t0: d.now(),
    paused_at: null,
    step: 0,
    step_fails: 0,
    next_requested: false,
    error: null,
    seen: [],
    people: { sims: [], crew: "", me: null },
    memo: {},
    log: [],
  };
  await inTenant(d, tenant, async (c) => {
    if (a.scenario === "S3" || FINAL_PHASES.includes(a.phase as Phase)) await noOtherFinal(c);
    await insertRun(c, run, d.now());
  });
  return run;
}

/** The run once its set-up is over (or failed): the driver's ticks take it from the row. */
export async function waitForSetUp(
  d: CommandDeps,
  tenant: string,
  id: string,
  o: { timeoutMs: number; pollMs: number; sleep?: (ms: number) => Promise<void> },
): Promise<TestRun> {
  const sleep = o.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const deadline = Date.now() + o.timeoutMs;
  for (;;) {
    const run = await inTenant(d, tenant, (c) => runById(c, id));
    if (run === null) throw new Error(`run ${id} is gone`);
    const setup = scenarioOf(run).setup.length;
    if (run.step >= setup || run.state !== "running" || run.step_fails > 0) return run;
    if (Date.now() > deadline)
      throw new Error(`the set-up is still running: see status (the driver runs it in the module)`);
    await sleep(o.pollMs);
  }
}

export const nextCommand = (d: CommandDeps, tenant: string): Promise<TestRun> =>
  inTenant(d, tenant, async (c) => {
    const run = await lockActiveRun(c);
    if (run === null) throw new Refused("no test run: start one first");
    await saveRun(c, run.id, { next_requested: true });
    return run;
  });

export const pauseCommand = (d: CommandDeps, tenant: string) =>
  inTenant(d, tenant, (c) => pauseRun(c, d.now()));

export const resumeCommand = (d: CommandDeps, tenant: string) =>
  inTenant(d, tenant, (c) => resumeRun(c, d.now()));

export const readActive = (d: CommandDeps, tenant: string) =>
  inTenant(d, tenant, (c) => activeRun(c));

/**
 * Ends the run: the driver stops first (`cleaning`, committed before anything goes), then #1034's
 * cleanup of the Test Cup and admin's revoke of the run's sessions and simulated users. `cleaned`
 * only when both are done, so a rerun finishes what is left; `force` marks it so anyway, also when
 * a step threw, since one run left in `cleaning` refuses every new one, and the report says what
 * is left.
 */
export async function cleanupCommand(
  d: CommandDeps,
  tenant: string,
  id: string | null,
  force = false,
): Promise<{ text: string; clean: boolean }> {
  const run = await inTenant(d, tenant, async (c) => {
    const r = id === null ? await lockActiveRun(c) : await runById(c, id);
    if (r === null) throw new Refused(id === null ? "no test run to clean up" : `no run ${id}`);
    if (r.state !== "cleaned") await saveRun(c, r.id, { state: "cleaning" });
    return r;
  });
  // A step that throws is a line of the answer, not the end of it: `force` must still end a run
  // whose Test Cup is gone by hand or whose admin is down.
  const failed = (what: string, e: unknown) =>
    `${what}: failed: ${e instanceof Error ? e.message : String(e)}`;
  const report =
    run.tournament_id === ""
      ? { text: "clean", clean: true }
      : await d
          .cleanup(tenant, run.tournament_id)
          .catch((e: unknown) => ({ text: failed("cleanup", e), clean: false }));
  const lines = report.clean ? [] : [report.text];
  let revoked = true;
  try {
    lines.push(`admin: ${String((await d.admin.revoke(run.id)).length)} signed-in people ended`);
  } catch (e) {
    revoked = false;
    lines.push(failed("admin", e));
  }
  const done = report.clean && revoked;
  if (done || force) {
    // The sessions are ended now: a cleaned row keeps no one's id, name or session value. The
    // memo goes too: the steps keep players' ids and session ids in it (no_show, signed, sessions).
    const nobody = { sims: [], crew: "", me: null };
    await inTenant(d, tenant, (c) =>
      saveRun(c, run.id, { state: "cleaned", me: null, people: nobody, memo: {} }),
    );
    lines.push(done ? "clean" : "forced: the run is cleaned; what is left above stays");
  }
  return { text: lines.join("\n"), clean: done };
}
