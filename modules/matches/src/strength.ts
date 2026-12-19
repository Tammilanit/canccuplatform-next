/**
 * What earlier runs of the same game say (design section 8, D13): each player's strength for the
 * balance suggestion and the seeding, and last time's keep-apart pairs as a suggestion.
 */
import type { SqlClient } from "@lanstage/kit";
import { shuffle, type Rng } from "@lanstage/tourney-core";
import type { Placement, Run } from "./types.js";

/** Strength is 0..100: 100 always won, 0 always last; someone new counts as the average. */
const NEUTRAL = 50;

/** Each entrant's strength from this event's settled runs of the same game before this one. */
export async function strengths(
  c: SqlClient,
  r: Run,
): Promise<{ byEntrant: Map<string, number>; known: Set<string> }> {
  const { rows } = await c.query(
    `SELECT placements FROM matches_runs
     WHERE game_key = $1 AND purpose = $2 AND state = 'done' AND created_at < $3 AND id <> $4`,
    [r.run.game_key, r.run.purpose, r.run.created_at, r.run.id],
  );
  const scores = new Map<string, number[]>();
  for (const { placements } of rows as { placements: Placement[] | null }[]) {
    const list = placements ?? [];
    const places = list.map((p) => p.place).filter((p): p is number => p !== null);
    const worst = Math.max(2, list.length, ...places);
    for (const p of list) {
      // "Took part" (no place) scores as the last place.
      const score = p.place === null ? 0 : (worst - p.place) / (worst - 1);
      for (const person of p.people) {
        if (person.user_id === null) continue;
        scores.set(person.user_id, [...(scores.get(person.user_id) ?? []), score * 100]);
      }
    }
  }
  const mean = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / xs.length;
  const known = new Set<string>();
  const found = new Map<string, number>();
  for (const e of r.entrants) {
    const s = e.user_id === null ? undefined : scores.get(e.user_id);
    if (s !== undefined) {
      found.set(e.id, mean(s));
      known.add(e.id);
    }
  }
  const average = found.size === 0 ? NEUTRAL : mean([...found.values()]);
  const byEntrant = new Map(r.entrants.map((e) => [e.id, found.get(e.id) ?? average]));
  return { byEntrant, known };
}

/**
 * The sides in seed order (D13): by strength from earlier results in the same game, strongest
 * first; with no earlier result for anyone, random. Ties keep a random order.
 */
export function seedOrder(
  sides: { id: string; members: string[] }[],
  s: { byEntrant: Map<string, number>; known: Set<string> },
  rng: Rng,
): string[] {
  const mixed = shuffle(sides, rng);
  if (!sides.some((side) => side.members.some((m) => s.known.has(m)))) {
    return mixed.map((x) => x.id);
  }
  const total = (side: { members: string[] }) =>
    side.members.reduce((a, m) => a + (s.byEntrant.get(m) ?? NEUTRAL), 0) /
    Math.max(1, side.members.length);
  return mixed
    .map((side, i) => ({ id: side.id, strength: total(side), i }))
    .sort((a, b) => b.strength - a.strength || a.i - b.i)
    .map((x) => x.id);
}

/**
 * The keep-apart pairs of the previous run of the same game, as pairs of this run's entrants:
 * offered as a suggestion, never applied by itself (design section 8).
 */
export async function lastPairs(c: SqlClient, r: Run): Promise<[string, string][]> {
  const { rows } = await c.query(
    `SELECT ea.user_id AS a, eb.user_id AS b FROM matches_keep_apart k
     JOIN matches_entrants ea ON ea.tenant_id = k.tenant_id AND ea.id = k.a
     JOIN matches_entrants eb ON eb.tenant_id = k.tenant_id AND eb.id = k.b
     WHERE k.run_id = (
       SELECT r.id FROM matches_runs r
       WHERE r.game_key = $1 AND r.purpose = $2 AND r.created_at < $3 AND r.id <> $4
         AND EXISTS (SELECT 1 FROM matches_keep_apart x WHERE x.tenant_id = r.tenant_id AND x.run_id = r.id)
       ORDER BY r.created_at DESC LIMIT 1)`,
    [r.run.game_key, r.run.purpose, r.run.created_at, r.run.id],
  );
  const byUser = new Map(
    r.entrants.filter((e) => e.user_id !== null).map((e) => [e.user_id as string, e.id]),
  );
  const out: [string, string][] = [];
  for (const { a, b } of rows as { a: string | null; b: string | null }[]) {
    const x = a === null ? undefined : byUser.get(a);
    const y = b === null ? undefined : byUser.get(b);
    if (x === undefined || y === undefined) continue;
    const pair: [string, string] = x < y ? [x, y] : [y, x];
    if (!r.apart.some(([p, q]) => p === pair[0] && q === pair[1])) out.push(pair);
  }
  return out;
}
