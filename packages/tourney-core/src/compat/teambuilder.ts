// finals-core v1.0.1's `teambuilder`: teams of 3 by `ranking`, over the general team builder.
import { finals } from "../presets/finals.js";
import { form } from "../teams.js";

/** Any object with a numeric `ranking`; other fields are kept as-is. */
export interface Player {
  ranking: number;
}
export interface Team<P extends Player = Player> {
  players: P[];
  /** Sum of the players' rankings. */
  sum: number;
}

/** Splits players into teams of 3 with sums as even as possible; the best of `tries` random attempts. Expects a multiple of 3 players. */
export function buildTeams<P extends Player>(
  players: readonly P[],
  rng: () => number = Math.random,
  tries: number = finals.tries,
): Team<P>[] {
  const formed = form(players, {
    size: finals.team_size,
    rng,
    tries,
    strength: (p) => p.ranking,
    idOf: (p) => players.indexOf(p),
    apart: [],
  });
  return formed.teams.map((t, i) => ({ players: t, sum: formed.sums[i] ?? 0 }));
}
