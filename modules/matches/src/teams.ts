/**
 * The team maker (design section 8, mockup plan-team-maker): random or balanced teams from the
 * core, pins kept, keep-apart pairs, leftovers listed; swap, place and pin by hand. Teams change
 * only while "Make the teams" is not taken: to change them later, undo it first.
 */
import { build_teams, type Rng } from "@lanstage/tourney-core";
import type { Work } from "./act.js";
import { conflict, invalid } from "./errors.js";
import { isSolo } from "./settings.js";
import { stepOf } from "./steps.js";
import { newId } from "./store.js";
import { strengths } from "./strength.js";
import type { Run, Team } from "./types.js";

export function checkTeamsOpen(r: Run): void {
  if (r.run.state !== "setup") throw conflict("run_locked", "The run is locked: teams stay.");
  if (isSolo(r.run.settings)) throw conflict("no_teams", "Solo play has no teams.");
  if (stepOf(r, "", "make_teams").state === "done") {
    throw conflict("teams_made", "The teams are made: undo the step to change them.");
  }
}

interface Player {
  id: string;
  strength: number;
}

/**
 * Re-roll: new teams of the run's size from its entrants, `balanced` by earlier results or
 * random. Pinned players stay in their team; who does not fit a whole team is a leftover, the
 * latest sign-ups first.
 */
export async function buildTeams(w: Work, balanced: boolean, rng: Rng): Promise<void> {
  const r = w.r;
  const { team_size: size, team_limit } = r.run.settings;
  const pins = new Map<string, string>();
  for (const t of r.teams) for (const m of t.members) if (m.pinned) pins.set(m.entrant_id, t.id);
  const count = Math.min(Math.floor(r.entrants.length / size), team_limit ?? Infinity);
  if (count < 2) throw conflict("too_few_players", `Two teams of ${size} need more players.`);
  const ordered = [...r.entrants].sort(
    (a, b) => Number(pins.has(b.id)) - Number(pins.has(a.id)) || a.position - b.position,
  );
  const playing = ordered.slice(0, count * size);
  if ([...pins.keys()].some((id) => !playing.some((p) => p.id === id))) {
    throw conflict("too_many_pinned", "More players are pinned than the teams hold.");
  }
  const s = await strengths(w.c, r);
  const players: Player[] = playing.map((e) => ({
    id: e.id,
    // Random teams: every player alike, so the core's swaps keep the shuffled split.
    strength: balanced ? (s.byEntrant.get(e.id) ?? 50) : 0,
  }));
  const formed = build_teams(players, { size, rng, apart: r.apart }).teams.map((t) =>
    t.players.map((p) => p.id),
  );
  const slots = placePins(formed, pins, players);
  await w.c.query(`DELETE FROM matches_teams WHERE run_id = $1`, [r.run.id]);
  for (const [i, slot] of slots.entries()) {
    const id = slot.team ?? newId("tm");
    await w.c.query(
      `INSERT INTO matches_teams (run_id, id, number, name, formed_by) VALUES ($1, $2, $3, $4, $5)`,
      [r.run.id, id, i + 1, `Team ${i + 1}`, balanced ? "crew" : "random"],
    );
    for (const entrant of slot.members) {
      await w.c.query(
        `INSERT INTO matches_team_members (run_id, entrant_id, team_id, pinned) VALUES ($1, $2, $3, $4)`,
        [r.run.id, entrant, id, pins.get(entrant) === slot.team],
      );
    }
  }
  w.emit("matches.run.teams_changed");
}

/**
 * Gives each formed team the id of the pinned team most of its pins belong to, then swaps every
 * pinned player still elsewhere with the closest-strength unpinned player of their own team.
 */
function placePins(
  formed: string[][],
  pins: Map<string, string>,
  players: Player[],
): { team: string | null; members: string[] }[] {
  const slots = formed.map((members) => ({ team: null as string | null, members: [...members] }));
  const wanted = [...new Set(pins.values())];
  for (const team of wanted) {
    let best: (typeof slots)[number] | undefined;
    let most = -1;
    for (const slot of slots) {
      if (slot.team !== null) continue;
      const n = slot.members.filter((m) => pins.get(m) === team).length;
      if (n > most) [best, most] = [slot, n];
    }
    if (best) best.team = team;
  }
  const strength = (id: string) => players.find((p) => p.id === id)?.strength ?? 0;
  for (const [entrant, team] of pins) {
    const from = slots.find((s) => s.members.includes(entrant));
    const to = slots.find((s) => s.team === team);
    if (!from || !to || from === to) continue;
    const swap = to.members
      .filter((m) => pins.get(m) !== team)
      .sort(
        (a, b) =>
          Math.abs(strength(a) - strength(entrant)) - Math.abs(strength(b) - strength(entrant)),
      )[0];
    if (swap === undefined) continue;
    from.members[from.members.indexOf(entrant)] = swap;
    to.members[to.members.indexOf(swap)] = entrant;
  }
  return slots;
}

function teamOf(r: Run, entrant: string): Team | undefined {
  return r.teams.find((t) => t.members.some((m) => m.entrant_id === entrant));
}

function entrant(r: Run, id: string): void {
  if (!r.entrants.some((e) => e.id === id)) throw invalid("entrant_id", "is not in this run");
}

async function byCrew(w: Work, teams: (Team | undefined)[]): Promise<void> {
  for (const t of teams) {
    if (t) await w.c.query(`UPDATE matches_teams SET formed_by = 'crew' WHERE id = $1`, [t.id]);
  }
}

/** Swaps two players between teams, or a player and a leftover. */
export async function swap(w: Work, a: string, b: string): Promise<void> {
  entrant(w.r, a);
  entrant(w.r, b);
  const ta = teamOf(w.r, a);
  const tb = teamOf(w.r, b);
  if (a === b || ta === tb) throw invalid("entrant_ids", "must be two players of different teams");
  for (const [who, to] of [
    [a, tb],
    [b, ta],
  ] as const) {
    await w.c.query(`DELETE FROM matches_team_members WHERE entrant_id = $1`, [who]);
    if (to) {
      await w.c.query(
        `INSERT INTO matches_team_members (run_id, entrant_id, team_id) VALUES ($1, $2, $3)`,
        [w.r.run.id, who, to.id],
      );
    }
  }
  await byCrew(w, [ta, tb]);
  w.emit("matches.run.teams_changed");
}

/** Places a player in a team, or back among the leftovers (`team` null). */
export async function place(w: Work, who: string, team: string | null): Promise<void> {
  entrant(w.r, who);
  const target = team === null ? undefined : w.r.teams.find((t) => t.id === team);
  if (team !== null && target === undefined) throw invalid("team_id", "is not a team of this run");
  const from = teamOf(w.r, who);
  await w.c.query(`DELETE FROM matches_team_members WHERE entrant_id = $1`, [who]);
  if (target) {
    await w.c.query(
      `INSERT INTO matches_team_members (run_id, entrant_id, team_id) VALUES ($1, $2, $3)`,
      [w.r.run.id, who, target.id],
    );
  }
  await byCrew(w, [from, target]);
  w.emit("matches.run.teams_changed");
}

export async function pin(w: Work, who: string, pinned: boolean): Promise<void> {
  entrant(w.r, who);
  if (teamOf(w.r, who) === undefined)
    throw conflict("not_in_team", "Place the player in a team first.");
  await w.c.query(`UPDATE matches_team_members SET pinned = $2 WHERE entrant_id = $1`, [
    who,
    pinned,
  ]);
  w.emit("matches.run.teams_changed");
}

/** Replaces the run's keep-apart pairs. */
export async function keepApart(w: Work, pairs: unknown): Promise<void> {
  if (!Array.isArray(pairs) || pairs.length > 100)
    throw invalid("pairs", "must be a list of pairs");
  const clean = new Set<string>();
  for (const pair of pairs) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      typeof pair[0] !== "string" ||
      typeof pair[1] !== "string"
    ) {
      throw invalid("pairs", "each pair is two entrant ids");
    }
    const [x, y] = [...(pair as [string, string])].sort();
    entrant(w.r, x as string);
    entrant(w.r, y as string);
    // The core refuses a pair naming one player twice; so does the API.
    if (x === y) throw invalid("pairs", "a pair names two different players");
    clean.add(`${x as string}\n${y as string}`);
  }
  await w.c.query(`DELETE FROM matches_keep_apart WHERE run_id = $1`, [w.r.run.id]);
  for (const p of clean) {
    const [a, b] = p.split("\n");
    await w.c.query(`INSERT INTO matches_keep_apart (run_id, a, b) VALUES ($1, $2, $3)`, [
      w.r.run.id,
      a,
      b,
    ]);
  }
  w.emit("matches.run.teams_changed");
}

/** "Make the teams" may be taken: at least two teams, none empty, within the caller's limit. */
export function checkTeamsMade(r: Run): void {
  const limit = r.run.settings.team_limit;
  if (r.teams.length < 2 || r.teams.some((t) => t.members.length === 0)) {
    throw conflict("teams_incomplete", "Make at least two teams, none of them empty.");
  }
  if (limit !== null && r.teams.length > limit) {
    throw conflict("over_limit", `At most ${limit} teams.`);
  }
}

/** The keep-apart pairs that share a team now. */
export function together(r: Run): [string, string][] {
  return r.apart.filter(([a, b]) => {
    const t = teamOf(r, a);
    return t !== undefined && t === teamOf(r, b);
  });
}
