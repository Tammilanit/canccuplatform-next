/**
 * The scenarios' set-up (#1041): the people and the Test Cup, and the earlier sessions S2, S3 and
 * S4 start from, played through the same routes at once and then backdated (Q4: only the
 * tournament's own session times move; matches keeps no clock).
 */
import { onSession } from "../store.js";
import { ok } from "./actor.js";
import { closeSignUp, makeSession, makeTeams, press, type SessionSpec, stepDone } from "./crew.js";
import { type Outcome, type StepCtx, atMinute, crewOf, memoOf, mustSession, runOf } from "./ctx.js";
import { playPass } from "./matchplay.js";
import { mintPeople } from "./people.js";
import { signUp, signUpMe } from "./play.js";

/** The Test Cup's own timings (set on the cup, not the event): 5 minutes, a minute when fast. */
const SLOT_MINUTES = 5;

/** The people, the reader switched on for the drawn shots, and `Test Cup <run>`. */
export async function setUpCup(x: StepCtx): Promise<Outcome> {
  if (x.run.people.sims.length === 0) {
    x.run.people = await mintPeople(x.admin, x.run.id, x.run.me);
    x.log(`set-up: ${String(x.run.people.sims.length)} simulated players and the Test crew`);
  }
  const crew = crewOf(x);
  if (x.run.tournament_id === "") x.run.tournament_id = await lostCup(x);
  if (x.run.tournament_id === "") {
    // The first tournament made is the event's default, and #1034's cleanup refuses the default
    // one: on an event that has none yet (a fresh CI stack), make the plain one first, as the
    // first session would (P8), so the Test Cup is never the default.
    const all = ok(await crew.call("GET", "/api/tournament/tournaments"), "the tournaments").body;
    if (!(all.tournaments as { is_default: boolean }[]).some((t) => t.is_default))
      ok(await crew.call("POST", "/api/tournament/tournaments", { name: "Tournament" }), "the default tournament"); // prettier-ignore
    const minutes = x.run.speed === "fast" ? 1 : SLOT_MINUTES;
    const a = await crew.call("POST", "/api/tournament/tournaments", {
      name: `Test Cup ${x.run.id}`,
      settings: { lobby_minutes: minutes, last_call_minutes: minutes, final_size: 4 },
    });
    x.run.tournament_id = (ok(a, "make the Test Cup").body.tournament as { id: string }).id;
    x.log(`set-up: Test Cup ${x.run.id}`);
  }
  // The dev reader reads the drawn shots once the lead's switch is on (contracts, Dev only).
  const reader = ok(await crew.call("GET", "/api/tournament/reader"), "the reader").body;
  if (reader.enabled !== true)
    ok(await crew.call("PUT", "/api/tournament/reader", { enabled: true }), "reader on");
  return "done";
}

/**
 * The Test Cup a tick made before its end was lost (a restart mid-step): the run's id is in its
 * name, so it is taken again rather than made twice, which the cleanup would never find.
 */
async function lostCup(x: StepCtx): Promise<string> {
  const r = await x.c.query(
    `SELECT id FROM tournament_tournaments WHERE name = $1 ORDER BY created_at, id LIMIT 1`,
    [`Test Cup ${x.run.id}`],
  );
  const id = (r.rows[0] as { id: string } | undefined)?.id ?? "";
  if (id !== "") x.log(`set-up: Test Cup ${x.run.id} taken again`);
  return id;
}

/** Who plays an earlier session: simulated players by number, and "me" for the PO's account. */
export type Who = number | "me";

/**
 * An earlier session, made with its start a few minutes ahead, everyone signed up, closed, teams
 * made and announced, locked, its matches played and scored in the order given (`placed`, best
 * first; otherwise the drawn order), then backdated to end `endsAt` minutes from +0.
 */
export function playedThrough(
  spec: SessionSpec,
  players: Who[],
  endsAt: number,
  placed?: Who[],
): (x: StepCtx) => Promise<Outcome> {
  return async (x) => {
    if ((await locked(x, { ...spec, starts: 3, closes: 2 }, players, true)) === "wait")
      return "wait";
    const s = await mustSession(x, spec.key);
    if (placed !== undefined) orderMatch(x, await runOf(x, s), placed);
    if ((await playPass({ ...x, hurry: true }, spec.key)) === "wait") return "wait";
    if ((await mustSession(x, spec.key)).status !== "finished") return "wait";
    await backdate(x, s.id, atMinute(x, endsAt));
    return "done";
  };
}

/** The S2 bracket: everyone signed up, the teams made and announced, locked: round 1 is ready. */
export const lockedBracket =
  (spec: SessionSpec, players: Who[]) =>
  (x: StepCtx): Promise<Outcome> =>
    locked(x, spec, players, false);

/** Without `--me`, the PO's place goes to the last simulated player. */
const simFor = (x: StepCtx, p: Who): number | "me" =>
  p === "me" && x.run.people.me === null ? x.run.people.sims.length : p;

/** Made, everyone signed up, closed, teams made and announced, locked. */
async function locked(
  x: StepCtx,
  spec: SessionSpec,
  players: Who[],
  quiet: boolean,
): Promise<Outcome> {
  await makeSession(x, spec);
  const s = await mustSession(x, spec.key);
  const flags = memoOf<Record<string, boolean>>(x, "flags", {});
  if (flags[`signed:${s.id}`] !== true) {
    for (const p of players.map((q) => simFor(x, q)))
      await (p === "me" ? signUpMe(x, s) : signUp(x, p, s));
    flags[`signed:${s.id}`] = true;
    // The past sessions carry no stranger or unreadable shot: the PO watches the new ones.
    if (quiet) flags[`stranger:${s.id}`] = flags[`unreadable:${s.id}`] = true;
  }
  await closeSignUp(x, s);
  const run = await runOf(x, s);
  if (stepDone(run.steps, "lock_and_start")) return "done";
  if (s.settings.team_size > 1) {
    await makeTeams(x, s, run);
    await press(x, s, "steps/announce");
  }
  await press(x, s, "steps/lock_and_start");
  return "wait";
}

/** The result of a one-match session in the given order, by the people's entrant ids. */
function orderMatch(x: StepCtx, run: Awaited<ReturnType<typeof runOf>>, placed: Who[]): void {
  const m = run.matches[0];
  if (m === undefined) return;
  const userOf = (p: Who) =>
    p === "me" ? (x.run.people.me?.user_id ?? x.run.people.sims.at(-1)?.user_id) : x.run.people.sims[p - 1]?.user_id; // prettier-ignore
  const sideOf = (p: Who) => {
    const e = run.entrants.find((n) => n.user_id === userOf(p))?.id;
    return m.sides.find((side) => e !== undefined && side.entrant_ids.includes(e))?.side_id;
  };
  const order = placed.map(sideOf).filter((id): id is string => id !== undefined);
  const rest = m.sides.map((side) => side.side_id).filter((id) => !order.includes(id));
  const memo = memoOf<Record<string, { order?: string[] }>>(x, "matches", {});
  memo[m.id] = { ...memo[m.id], order: [...order, ...rest] };
}

/**
 * Moves a finished session into the past: it ends at `endsAt`, its reveal is over, and the agenda
 * and the screens hear of it (`tournament.session.changed`).
 */
export async function backdate(x: StepCtx, sessionId: string, endsAt: Date): Promise<void> {
  const actor = { user_id: null, name: "Test run" };
  await onSession(x.deps, x.c, sessionId, actor, async (w) => {
    const length = 30 * 60_000;
    const starts = new Date(endsAt.getTime() - length);
    await w.c.query(
      `UPDATE tournament_sessions SET starts_at = $2, ends_at = $3,
         registration_closes_at = $4, registration_opens_at = NULL,
         reveal = CASE WHEN reveal IS NULL THEN NULL
                       ELSE jsonb_set(reveal, '{at}', to_jsonb($5::text)) END
       WHERE id = $1`,
      [
        sessionId,
        starts,
        endsAt,
        new Date(starts.getTime() - 5 * 60_000),
        new Date(endsAt.getTime() - 60_000).toISOString(),
      ],
    );
    w.emit("tournament.session.changed", () => ({
      changed: ["ends_at", "registration_closes_at", "starts_at"],
      actor_user_id: null,
    }));
  });
  x.wrote = true;
  x.log(`set-up: ${sessionId} moved to end ${endsAt.toISOString().slice(11, 16)}`);
}
