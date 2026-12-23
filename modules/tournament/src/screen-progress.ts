/**
 * The screens' `progress` (contracts/tournament.md, The screens' read): a running bracket's rounds
 * (#948), else the heats of a session's tournament (#1495, D10; mockup 06's "Heat 2 of 4 · Heat 1
 * done · heat 2 live · Final at 22:30"). A heat is one of the tournament's sessions other than the
 * final, as `phase.session.number` and `of` count them.
 */
import type { SqlClient } from "@lanstage/kit";
import type { Loaded } from "./store.js";
import { isBracket, sessionName, sessionView } from "./views.js";

function bracketProgress(l: Loaded) {
  const run = l.s.run;
  if (run == null || run.state !== "locked") return null;
  const round = Math.max(1, ...run.rounds.map((r) => r.number));
  const rounds = run.format?.rounds.length ?? round;
  const total =
    run.format?.rounds.reduce((a, r) => a + (r.groups?.length ?? 1), 0) ?? run.matches.length;
  const doneCount = run.matches.filter((m) => m.state === "scored").length;
  return {
    mode: "bracket",
    title: sessionName(l.s),
    session: { id: l.s.id, name: sessionName(l.s) },
    round,
    rounds,
    matches_done: doneCount,
    matches_total: total,
    teams_left: sessionView(l).teams_left,
    text: `Round ${String(round)} of ${String(rounds)} · ${String(doneCount)} of ${String(total)} matches done`,
  };
}

interface HeatRow {
  id: string;
  status: string;
  is_final: boolean;
  starts_at: Date;
  game_name: string;
  label: string;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Heat 1 done · heat 2 live", "2 heats done · heat 3 live", "Heat 1 live", "1 of 3 heats done". */
function lineOf(done: number, live: number, heat: number, heats: number): string {
  if (live === 0) return `${String(done)} of ${String(heats)} heats done`;
  const before = done === 0 ? "" : done === 1 ? "Heat 1 done · " : `${String(done)} heats done · `;
  return capital(`${before}heat ${String(heat)} live`);
}

/** The heats of `l`'s tournament, once one of them is played or being played; else null. */
async function heatsProgress(c: SqlClient, l: Loaded) {
  const { rows } = await c.query(
    `SELECT id, status, is_final, starts_at, game_name, label FROM tournament_sessions
     WHERE tournament_id = $1 AND status <> 'cancelled' ORDER BY starts_at, id`,
    [l.s.tournament_id],
  );
  const all = rows as unknown as HeatRow[];
  const heats = all.filter((r) => !r.is_final);
  const done = heats.filter((r) => r.status === "finished").length;
  const liveAt = heats.findIndex((r) => r.status === "running");
  if (heats.length === 0 || (done === 0 && liveAt === -1)) return null;
  // The heat live now, else the next to come, else the last one played.
  const at = liveAt !== -1 ? liveAt : Math.min(done, heats.length - 1);
  const shown = heats[at] as HeatRow;
  const heat = at + 1;
  const live = heats.filter((r) => r.status === "running").length;
  // The final's time while it is still ahead: once it is played, none.
  const final = all.find((r) => r.is_final && !["running", "finished"].includes(r.status));
  const name = shown.label === "" ? shown.game_name : `${shown.game_name} ${shown.label}`;
  return {
    mode: "heats",
    title: l.t.name,
    session: { id: shown.id, name },
    heat,
    heats: heats.length,
    heats_done: done,
    heats_live: live,
    // The stepped bar's share, as a bracket's matches.
    matches_done: done,
    matches_total: heats.length,
    text: `Heat ${String(heat)} of ${String(heats.length)}`,
    line: lineOf(done, live, heat, heats.length),
    final_at: final === undefined ? null : new Date(final.starts_at).toISOString(),
  };
}

/** `l`: the session the progress is about (the running one, else the latest played); else none. */
export async function progressOf(c: SqlClient, l: Loaded | undefined) {
  if (l === undefined) return null;
  // A bracket's rounds only while it runs; a bracket heat played is one of the heats.
  return isBracket(l.s) && l.s.run?.state === "locked" ? bracketProgress(l) : heatsProgress(c, l);
}
