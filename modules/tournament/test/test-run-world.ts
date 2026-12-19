// The test run's world (#1041): the module's test world with a fake dev sign-in whose people are
// the helpers' (`p<n>` players, `lead` the Test crew, `p20` the PO), and a run row to drive.
import { withTenant } from "@lanstage/kit";
import { type DriverDeps, tickTestRun } from "../src/test-run/driver.js";
import type { AdminDev } from "../src/test-run/people.js";
import { type TestRun, insertRun, runById } from "../src/test-run/store.js";
import { T0, type World } from "./helpers.js";

export function fakeDevSignIn(): AdminDev & { revoked: string[] } {
  const revoked: string[] = [];
  return {
    revoked,
    mint: (body) => {
      if (body.existing_user !== undefined)
        return Promise.resolve({ user_id: "u_p20", name: "Player 20", session: "p20" });
      if (body.role === "lead")
        return Promise.resolve({ user_id: "u_lead", name: "Lead", session: "lead" });
      const n = (body.user_id ?? "").split("-").at(-1) ?? "";
      return Promise.resolve({ user_id: `u_p${n}`, name: `Player ${n}`, session: `p${n}` });
    },
    revoke: (run) => {
      revoked.push(run);
      return Promise.resolve(["u_p1"]);
    },
  };
}

export const newRun = (o: Partial<TestRun> = {}): TestRun => ({
  id: "abc123",
  tournament_id: "",
  scenario: "S1",
  phase: null,
  crew: "sim",
  me: null,
  speed: "normal",
  state: "running",
  t0: T0,
  paused_at: null,
  step: 0,
  step_fails: 0,
  next_requested: false,
  error: null,
  seen: [],
  people: { sims: [], crew: "", me: null },
  memo: {},
  log: [],
  ...o,
});

export const driverOf = (w: World, admin: AdminDev): DriverDeps => ({
  deps: w.deps,
  admin,
  app: w.app,
});

export async function startRun(w: World, run: TestRun): Promise<void> {
  await withTenant("demo", () => w.deps.db.tenant((c) => insertRun(c, run, w.now)));
}

export const readRun = (w: World, id = "abc123") =>
  withTenant("demo", () => w.deps.db.tenant((c) => runById(c, id))) as Promise<TestRun>;

/** Ticks at +minutes (normal speed). */
export async function tickAt(w: World, d: DriverDeps, minutes: number): Promise<TestRun> {
  w.now = new Date(T0.getTime() + minutes * 60_000);
  await tickTestRun(d, "demo");
  return readRun(w);
}
