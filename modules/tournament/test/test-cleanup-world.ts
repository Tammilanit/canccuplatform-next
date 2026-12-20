/**
 * A Test Cup with a session in every phase beside the Demo Game Cup, for the test-run cleanup's
 * tests: sign-ups by two simulated people and one real person, a match, a champion's photo and a
 * score screen, and tournament events on the event's stream naming either cup.
 */
import { tenantStream, withTenant } from "@lanstage/kit";
import type { World } from "./helpers.js";
import { createSession } from "./helpers.js";

export const TEST_CUP = "tn_testcup1";
export const DEMO_CUP = "tn_democup1";

export interface Seeded {
  sessions: Record<"open" | "closed" | "running" | "finished" | "cancelled", string>;
  runs: string[];
  demoSession: string;
  match: string;
  /** Envelope ids of the events naming the Test Cup, and of one naming the Demo Game Cup. */
  testEvents: string[];
  demoEvent: string;
}

const PHASES = ["open", "closed", "running", "finished", "cancelled"] as const;
const STATUS = {
  open: "registration_open",
  closed: "registration_closed",
  running: "running",
  finished: "finished",
  cancelled: "cancelled",
} as const;

async function sql(w: World, text: string, values: unknown[] = []): Promise<void> {
  await withTenant("demo", () => w.deps.db.tenant((c) => c.query(text, values)));
}

/** Adds an event to the event's tournament stream as the bus would, and answers its id. */
export async function publish(w: World, type: string, data: Record<string, unknown>) {
  const id = `ev_${Math.random().toString(16).slice(2, 10)}`;
  const event = { id, type, source: "tournament", tenant: "demo", version: 1, data };
  await w.store.xadd(
    tenantStream("tournament", "demo"),
    { event: JSON.stringify(event) },
    { maxlen: 10_000, approximate: true },
  );
  return id;
}

export async function seedTestCup(w: World): Promise<Seeded> {
  const now = w.now;
  await sql(
    w,
    `INSERT INTO tournament_tournaments (id, name, is_default, settings, created_at)
     VALUES ($1, 'Demo Game Cup', true, '{}', $3), ($2, 'Test Cup t1', false, '{}', $3)`,
    [DEMO_CUP, TEST_CUP, now],
  );
  const sessions = {} as Seeded["sessions"];
  const runs: string[] = [];
  for (const phase of PHASES) {
    const s = await createSession(w, { tournament_id: TEST_CUP, label: phase });
    sessions[phase] = s.id;
    runs.push(s.run_id);
    await sql(w, `UPDATE tournament_sessions SET status = $2 WHERE id = $1`, [s.id, STATUS[phase]]);
  }
  // The finished session's run is settled: matches refuses to cancel it (run_settled).
  const settled = w.matches.runs.get(runs[3] ?? "");
  if (settled !== undefined) settled.state = "done";
  const demo = await createSession(w, { tournament_id: DEMO_CUP, label: "demo" });
  for (const [session, user] of [
    [sessions.open, "sim-t1-1"],
    [sessions.finished, "sim-t1-2"],
    [sessions.finished, "u_po"],
    [demo.id, "u_demo"],
  ] as const) {
    await sql(
      w,
      `INSERT INTO tournament_registrations (session_id, user_id, name, state, added_by, registered_at)
       VALUES ($1, $2, $2, 'registered', 'self', $3)`,
      [session, user, now],
    );
  }
  const match = "tm_testcup1";
  await sql(
    w,
    `INSERT INTO tournament_matches (session_id, id, label) VALUES ($1, $2, 'Match 1')`,
    [sessions.finished, match],
  );
  await sql(
    w,
    `INSERT INTO tournament_points (session_id, position, user_id, name, side_name, points_placing, points)
     VALUES ($1, 1, 'sim-t1-2', 'Sim', 'Sim', 1, 10)`,
    [sessions.finished],
  );
  const testEvents = [
    await publish(w, "tournament.session.added", { session: { id: sessions.open } }),
    await publish(w, "tournament.match.called", {
      session_id: sessions.finished,
      user_ids: ["u_po"],
    }),
  ];
  const demoEvent = await publish(w, "tournament.session.added", { session: { id: demo.id } });
  return { sessions, runs, demoSession: demo.id, match, testEvents, demoEvent };
}
