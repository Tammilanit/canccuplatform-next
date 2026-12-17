/**
 * The players' side of the test run (#1041): sign-up through the hub's routes, and score screens
 * drawn for each match (sim-shot.ts, H3) sent through the real upload as a player of the match.
 */
import { randomInt } from "node:crypto";
import { readingOf, sendSimShot } from "../sim-shot.js";
import type { RunMatch, RunView } from "../types.js";
import { type Actor, RouteRefused, actorFor, ok } from "./actor.js";
import { scoringId } from "./crew.js";
import { type Look, type StepCtx, crewOf, memoOf, simOf } from "./ctx.js";

const registration = (s: Look) => `/api/tournament/sessions/${s.id}/registration/me`;

export async function signUp(x: StepCtx, n: number, s: Look): Promise<void> {
  ok(await simOf(x, n).call("PUT", registration(s), { registered: true }), `sim ${String(n)} signs up`); // prettier-ignore
}

/** "I can't make it". */
export async function leave(x: StepCtx, n: number, s: Look): Promise<void> {
  ok(await simOf(x, n).call("PUT", registration(s), { registered: false }), `sim ${String(n)} leaves`); // prettier-ignore
}

/** A latecomer's "Ask to join", after the close. */
export async function askToJoin(x: StepCtx, n: number, s: Look): Promise<void> {
  const a = await simOf(x, n).call("POST", `/api/tournament/sessions/${s.id}/join-requests`, {});
  if (a.status !== 409) ok(a, `sim ${String(n)} asks to join`);
}

/** The PO's account in the field (`--me`), for the set-up's sessions only. */
export async function signUpMe(x: StepCtx, s: Look): Promise<void> {
  const me = x.run.people.me;
  if (me === null) return;
  ok(
    await actorFor(x.stage, me.session).call("PUT", registration(s), { registered: true }),
    "you sign up",
  );
}

/** Whose shot it is, by the entrants' user ids: a simulated player of the match, else the crew. */
function uploaderOf(x: StepCtx, run: RunView, m: RunMatch): { who: Actor; as: "player" | "crew" } {
  const ids = new Set(
    m.sides
      .flatMap((side) => side.entrant_ids)
      .map((e) => run.entrants.find((p) => p.id === e)?.user_id),
  );
  const i = x.run.people.sims.findIndex((sim) => ids.has(sim.user_id));
  return i < 0 ? { who: crewOf(x), as: "crew" } : { who: simOf(x, i + 1), as: "player" };
}

/** The no-show of a session: signed up, never in a shot (the crew scores them so). */
export const noShowOf = (x: StepCtx, s: Look): string | undefined =>
  memoOf<Record<string, string>>(x, "no_show", {})[s.id];

/**
 * One drawn shot of the match, in the order the simulator decided for it (kept in the memo, so a
 * second shot and the crew's result agree). The session's first shot carries a name nobody in the
 * match is linked to, and its first match an extra unreadable shot, for the crew to settle.
 */
export async function uploadShot(
  x: StepCtx,
  s: Look,
  run: RunView,
  m: RunMatch,
  memo: { order?: string[]; screens?: string[]; uploads?: string[]; unreadable_due?: boolean },
): Promise<void> {
  memo.order ??= shuffle(m.sides.map((side) => side.side_id));
  const flags = memoOf<Record<string, boolean>>(x, "flags", {});
  const absent = noShowOf(x, s);
  const name = (e: string) => run.entrants.find((p) => p.id === e);
  const sides = memo.order.map((id) => {
    const side = m.sides.find((d) => d.side_id === id);
    const people = (side?.entrant_ids ?? []).map(name).filter((p) => p?.user_id !== absent);
    return { name: side?.name ?? id, players: people.map((p) => p?.name ?? "?") };
  });
  const stranger = flags[`stranger:${s.id}`] !== true;
  const unreadable = flags[`unreadable:${s.id}`] !== true;
  const { who, as } = uploaderOf(x, run, m);
  const routes = {
    upload: async (image: Buffer) => {
      const path = `/api/tournament/sessions/${s.id}/matches/${scoringId(s, m)}/score-screens?as=${as}`; // prettier-ignore
      const a = ok(await who.call("POST", path, undefined, { raw: image }), "upload a shot");
      return (a.body.screen as { id: string }).id;
    },
    stored: async (id: string) => {
      const a = await who.call("GET", `/api/tournament/score-screens/${id}/image`);
      if (a.bytes === undefined) throw new RouteRefused("the stored shot", a.status, "", "");
      return a.bytes;
    },
  };
  const send = (reading: ReturnType<typeof readingOf> | null) =>
    sendSimShot(x.db, routes, { tenant: x.tenant, session: s.id, game: gameOf(run), reading });
  if (memo.unreadable_due !== true) {
    const read = readingOf(sides, stranger ? { stranger: `Stranger_${x.run.id.slice(0, 3)}` } : {}); // prettier-ignore
    memo.screens = [...(memo.screens ?? []), await send(read)];
    memo.uploads = [...(memo.uploads ?? []), x.now.toISOString()];
    flags[`stranger:${s.id}`] = true;
    x.log(`players: a shot of ${s.label} ${m.label}${stranger ? " (a stranger in it)" : ""}`);
    if (!unreadable) return;
    // Noted before it is sent: if it fails, the next tick sends it alone, not the readable again.
    memo.unreadable_due = true;
  }
  memo.screens = [...(memo.screens ?? []), await send(null)];
  flags[`unreadable:${s.id}`] = true;
  delete memo.unreadable_due;
}

const gameOf = (run: RunView) => run.game.name;

function shuffle<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}
