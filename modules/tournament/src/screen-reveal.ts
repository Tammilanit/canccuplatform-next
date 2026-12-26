/**
 * The reveal on the screens' read (#948; #1090, the redesigned full frames 08s1–08t3, r2-08a/b,
 * r3-08s4, 09a–c): the results, the awards with their icon and reason, the whole standings as the
 * session moved them (award marks, the cut, a tie at the cut named), the recap's best stat and clip,
 * and the run of full frames the screens play from the reveal's start (decision q3 B). The run is
 * the tournament's, as its holds are: a bracket's early match holds the screens only that long.
 */
import type { SqlClient } from "@lanstage/kit";
import { fileUrl } from "./footage.js";
import { bracketLate, bracketSpot } from "./screen-bracket.js";
import {
  advancesPlace,
  advancesTo,
  awardStat,
  awardStatOf,
  revealScore,
  roundsOf,
} from "./screen-extras.js";
import type { StandingRow } from "./points.js";
import { standingsOf } from "./points.js";
import type { Loaded } from "./store.js";
import type { AwardIcon } from "./types.js";
import { isBracket } from "./views.js";

type Data = Record<string, unknown>;
const list = (v: unknown): Data[] => (Array.isArray(v) ? (v as Data[]) : []);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null); // prettier-ignore

/** A heat (more than two sides), a match of two, or a bracket's match before the semi-finals. */
export type RevealKind = "heat" | "match" | "short";
export type Frame = "winner" | "places" | "awards" | "standings";

/**
 * The full frames in order with their seconds (08-reveal-overview, r2-08-awards-overview): a solo
 * heat about 40 s, a team match about 28 s, an early bracket round about 12 s. The awards frame
 * only with awards; an early round's winner then holds the whole 12 s.
 */
export function revealSequence(
  kind: RevealKind,
  awards: number,
): { frame: Frame; seconds: number }[] {
  const plan: [Frame, number][] =
    kind === "heat"
      ? [["winner", 6], ["places", 10], ["awards", 10], ["standings", 15]]
      : kind === "match"
        ? [["winner", 8], ["awards", 8], ["standings", 12]]
        : [["winner", awards > 0 ? 6 : 12], ["awards", 6]]; // prettier-ignore
  return plan
    .filter(([frame]) => frame !== "awards" || awards > 0)
    .map(([frame, seconds]) => ({ frame, seconds }));
}

const reveal = (l: Loaded) => (l.s.reveal ?? {}) as Data;

/**
 * Which run the session's latest reveal plays: a bracket's match before the semi-finals of its own
 * bracket is short, any other two sides a match, more sides a heat. A run without a format (none
 * built yet) counts its rounds back from the last. A bracket match's reveal while the bracket runs
 * has no standings frame: the standings move at the bracket's end (settle.ts).
 */
export function sequenceOf(l: Loaded): { frame: Frame; seconds: number }[] {
  const r = reveal(l);
  const awards = list(r.awards).length;
  const run = l.s.run;
  const m = run?.matches.find((x) => x.id === r.match_id);
  if (isBracket(l.s) && run != null && m !== undefined && l.s.status !== "finished") {
    const late = bracketLate(run, m.id) ?? m.round >= roundsOf(run) - 1;
    return revealSequence(late ? "match" : "short", awards).filter((f) => f.frame !== "standings");
  }
  return revealSequence(list(r.results).length === 2 ? "match" : "heat", awards);
}

/** How long a bracket match's reveal holds the screens before its bracket is back (q3 B). */
export const sequenceMs = (l: Loaded) => sequenceOf(l).reduce((a, f) => a + f.seconds, 0) * 1000;

/** An award type's icon, the medal for the crew's own and for a type kept before icons. */
const iconOf = (l: Loaded, id: unknown): AwardIcon =>
  l.t.settings.award_types.find((t) => t.id === id)?.icon ?? "medal";

type TieReason = "wins" | "played" | "tie_break" | "undecided";

const TIE_TEXT: Record<TieReason, string> = {
  wins: "ahead on wins",
  played: "ahead on sessions played",
  tie_break: "ahead on the tie-break game",
  undecided: "level: the tie-break game decides",
};

/** Why the last one in is ahead of the first one out on the same points (D3's chain). */
function tieAtCut(rows: StandingRow[], size: number): TieReason | null {
  const [inside, out] = [rows[size - 1], rows[size]];
  if (inside === undefined || out === undefined || inside.points !== out.points) return null;
  if (inside.firsts !== out.firsts) return "wins";
  if (inside.played !== out.played) return "played";
  return inside.rank !== out.rank ? "tie_break" : "undecided";
}

/**
 * The shown places: equal points share a place ("9, 9, 11"), but where equal points straddle the
 * cut the chain's own places stay, so the hall sees who is in.
 */
function shownRanks(rows: StandingRow[], size: number): number[] {
  // One pass per points value, not per row: the standings are read on every screen poll.
  const tied = new Map<number, { first: number; last: number; count: number }>();
  rows.forEach((r, i) => {
    const t = tied.get(r.points);
    if (t === undefined) tied.set(r.points, { first: i, last: i, count: 1 });
    else Object.assign(t, { first: Math.min(t.first, i), last: Math.max(t.last, i), count: t.count + 1 }); // prettier-ignore
  });
  const above = new Map<number, number>();
  let higher = 0;
  for (const p of [...tied.keys()].sort((a, b) => b - a)) {
    above.set(p, higher);
    higher += tied.get(p)?.count ?? 0;
  }
  return rows.map((r) => {
    const t = tied.get(r.points);
    const straddles = t !== undefined && t.first < size && t.last >= size;
    return straddles ? r.rank : 1 + (above.get(r.points) ?? 0);
  });
}

/** Every award each person has in the tournament so far; this session's are fresh. */
async function marksOf(c: SqlClient, l: Loaded) {
  const { rows } = await c.query(
    `SELECT p.user_id, p.session_id, p.awards FROM tournament_points p
     JOIN tournament_sessions s ON s.tenant_id = p.tenant_id AND s.id = p.session_id
     WHERE s.tournament_id = $1 AND s.status = 'finished' AND NOT s.is_final
       AND p.user_id IS NOT NULL AND jsonb_array_length(p.awards) > 0
     ORDER BY s.starts_at, p.position`,
    [l.s.tournament_id],
  );
  const marks = new Map<string, { icon: AwardIcon; name: string; fresh: boolean }[]>();
  for (const r of rows as { user_id: string; session_id: string; awards: Data[] }[])
    for (const a of r.awards)
      marks.set(r.user_id, [...(marks.get(r.user_id) ?? []), { icon: iconOf(l, a.id), name: String(a.name), fresh: r.session_id === l.s.id }]); // prettier-ignore
  return marks;
}

/** The standings the reveal and the standings frames draw (r3-08s4, r3-09b, 09c); at most 60. */
async function standingsView(
  c: SqlClient,
  l: Loaded,
  after: StandingRow[],
  finalAt: string | null,
) {
  const size = l.t.settings.final_size;
  const moved = l.s.status === "finished" && !l.s.is_final;
  const before = moved ? await standingsOf(c, l.s.tournament_id, { without: l.s.id }) : [];
  const { rows: own } = moved
    ? await c.query(`SELECT user_id, points FROM tournament_points WHERE session_id = $1 AND user_id IS NOT NULL`, [l.s.id]) // prettier-ignore
    : { rows: [] };
  const gained = new Map((own as { user_id: string; points: number }[]).map((r) => [r.user_id, r.points])); // prettier-ignore
  const marks = await marksOf(c, l);
  const ranks = shownRanks(after, size);
  // Once per read, not once per row.
  const beforeRanks = shownRanks(before, size);
  const wasRank = new Map(before.map((b, i) => [b.person.user_id, beforeRanks[i]]));
  const tie = tieAtCut(after, size);
  return {
    final_size: size,
    final_at: finalAt,
    // The reason as a word beside its English text: a screen says it in its language (#1606).
    tie: tie === null ? null : TIE_TEXT[tie],
    tie_reason: tie,
    more: Math.max(0, after.length - 60),
    rows: after.slice(0, 60).map((r, i) => {
      const id = r.person.user_id ?? "";
      return {
        rank: ranks[i],
        name: r.person.name,
        points: r.points,
        gained: gained.get(id) ?? 0,
        before: moved ? (wasRank.get(id) ?? null) : null,
        awards: marks.get(id) ?? [],
      };
    }),
  };
}

/**
 * The session's best stat by the score screens' read, kills before score; none on a tie. A tie on
 * kills shows none: the top score is the stat only where no one has kills.
 */
export function bestStat(results: unknown): Data | null {
  for (const [stat, label] of [
    ["kills", "Most kills"],
    ["score", "Top score"],
  ] as const) {
    const all = list(results).flatMap((r) =>
      list(r.players).flatMap((p) => {
        const v = ((p.game_stats ?? {}) as Data)[stat];
        return typeof v === "number" ? [{ name: str((p.person as Data | null)?.name) ?? "", value: v }] : []; // prettier-ignore
      }),
    );
    if (all.length === 0) continue;
    const top = Math.max(...all.map((x) => x.value));
    const best = all.filter((x) => x.value === top);
    // `kind` beside the English `label`: a screen words it in its event's language (#1606).
    return best.length === 1 && best[0] !== undefined ? { label, kind: stat, name: best[0].name, value: top } : null; // prettier-ignore
  }
  return null;
}

/** The session's best clip for the recap: the crew's pinned one, else its newest; muted. */
async function bestClip(c: SqlClient, sessionId: string): Promise<Data | null> {
  const { rows } = await c.query(
    `SELECT id, name FROM tournament_footage
     WHERE session_id = $1 AND kind = 'clip' AND state = 'approved' AND file IS NOT NULL AND codec = 'ok'
     ORDER BY pinned DESC, created_at DESC LIMIT 1`,
    [sessionId],
  );
  const clip = rows[0] as { id: string; name: string } | undefined;
  return clip === undefined ? null : { url: fileUrl(clip.id), name: clip.name, muted: true };
}

/** The `reveal` phase's own fields (contracts/tournament.md, The screens' read). */
export async function revealContent(
  c: SqlClient,
  l: Loaded,
  after: StandingRow[],
  finalAt: string | null,
) {
  // prettier-ignore
  const r = reveal(l);
  const run = l.s.run;
  const finished = l.s.status === "finished";
  // A bracket match's sides get their cup points at the bracket's end (settle.ts): none yet.
  const early = isBracket(l.s) && !finished && r.match_id != null;
  // The frames' context (08t1, r2-08a): the match's round and number, where its sides go.
  const spot = isBracket(l.s) ? bracketSpot(run, r.match_id) : null;
  return {
    match_id: r.match_id ?? null,
    advances_to: spot === null ? advancesTo(run, r.match_id) : spot.advances_to,
    round_name: spot?.round_name ?? null,
    match_name: spot?.match_name ?? null,
    drops_to: spot?.drops_to ?? null,
    // The same in parts, which a screen words in its event's language (#1606).
    round_side: spot?.round_side ?? null,
    round_place: spot?.round_place ?? null,
    match_number: spot?.match_number ?? null,
    advances_side: spot === null ? (advancesPlace(run, r.match_id) === null ? null : "single") : spot.advances_side, // prettier-ignore
    advances_place: spot === null ? advancesPlace(run, r.match_id) : spot.advances_place,
    drops_to_lower: spot?.drops_to_lower ?? false,
    score: revealScore(run, r.match_id),
    // No standings, no standings frame: the frame before it is not held full bleed in its place.
    sequence: sequenceOf(l).filter((f) => f.frame !== "standings" || after.length > 0),
    results: list(r.results)
      .filter((x) => typeof x.rank === "number")
      .sort((a, b) => (a.rank as number) - (b.rank as number))
      .map((x) => {
        const people = list(x.people);
        return { rank: x.rank, name: x.name, points: early ? null : x.points, points_placing: typeof x.points_placing === "number" ? x.points_placing : null, members: people.length > 1 ? people.map((p) => ({ name: p.name })) : [] }; // prettier-ignore
      }),
    awards: list(r.awards).map((a) => ({
      name: (a.person as { name?: string } | undefined)?.name ?? "",
      award: a.name,
      points: a.points,
      stat: awardStat(r.results, a.person),
      // The stat in parts, which a screen words in its event's language (#1606).
      stat_kind: awardStatOf(r.results, a.person)?.kind ?? null,
      stat_value: awardStatOf(r.results, a.person)?.value ?? null,
      icon: iconOf(l, a.id),
      reason: str(a.reason),
    })),
    moves: list(r.moves).map((m) => {
      const before = m.before as number | null;
      const at = m.after as number;
      const move = before === null ? "new" : at < before ? "up" : at > before ? "down" : "flat";
      return { name: (m.person as { name?: string } | undefined)?.name ?? "", before, after: at, points: m.points, move }; // prettier-ignore
    }),
    standings: after.length === 0 ? null : await standingsView(c, l, after, finalAt),
    recap: finished ? { stat: bestStat(r.results), clip: await bestClip(c, l.s.id) } : null,
  };
}
