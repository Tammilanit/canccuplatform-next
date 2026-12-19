/**
 * `status` (#1041): what exists, the hall screens' phase as Screen reads it now, what is next and
 * who acts, and the run's last lines. Reads only.
 */
import { type SqlClient, withTenant } from "@lanstage/kit";
import type { Db } from "../db.js";
import { screenFeed } from "../screen-feed.js";
import { atMinute } from "./ctx.js";
import { stepsOf } from "./scenarios.js";
import { type TestRun, activeRun } from "./store.js";

const hhmm = (d: Date) => d.toISOString().slice(11, 16);

export function formatStatus(
  run: TestRun,
  sessions: { label: string; status: string; starts_at: Date }[],
  screen: { kind: string; session: string } | null,
): string {
  const steps = stepsOf(run);
  const next = steps[run.step];
  const who =
    next === undefined
      ? ""
      : next.who === "po" && run.crew === "me" && !run.next_requested
        ? "you (next hands it to the simulator)"
        : "the simulator";
  const waiting = typeof run.memo.waiting === "string" ? run.memo.waiting : null;
  return [
    `run ${run.id} · ${run.scenario}${run.phase === null ? "" : ` ${run.phase}`} · ${run.state} · ${run.speed} · crew ${run.crew}`, // prettier-ignore
    `Test Cup ${run.tournament_id === "" ? "(not made yet)" : run.tournament_id}`,
    ...sessions.map((s) => `  ${s.label}: ${s.status}, starts ${hhmm(s.starts_at)}`),
    `screen: ${screen === null ? "nothing of the tournament" : `${screen.kind} · ${screen.session}`}`,
    `seen: ${run.seen.length === 0 ? "nothing yet" : run.seen.join(", ")}`,
    next === undefined
      ? "next: nothing (the scenario is over: cleanup)"
      : `next: ${next.does} at ${hhmm(atMinute({ run }, next.at))} — ${who}`,
    ...(waiting === null ? [] : [`waiting for ${waiting}`]),
    ...(run.error === null ? [] : [`error: ${run.error}`]),
    ...run.log.slice(-5).map((l) => `  ${l}`),
  ].join("\n");
}

export async function statusText(db: Db, tenant: string, now: Date): Promise<string> {
  return withTenant(tenant, () =>
    db.tenant(async (c: SqlClient) => {
      const run = await activeRun(c);
      if (run === null) return "no test run";
      const r = await c.query(
        `SELECT label, status, starts_at FROM tournament_sessions WHERE tournament_id = $1 ORDER BY starts_at`,
        [run.tournament_id],
      );
      const feed = await screenFeed(c, now);
      const phase = feed.phase as { kind: string; session?: { name?: string } } | null;
      return formatStatus(
        run,
        r.rows as { label: string; status: string; starts_at: Date }[],
        phase === null ? null : { kind: phase.kind, session: phase.session?.name ?? "" },
      );
    }),
  );
}
