import { TourneyError } from "./error.js";
import type { Format, Game, Id, Round, Selection } from "./types.js";

export interface Context {
  format: Format;
  games: readonly Game[];
  /** The entrants in seed order; needed only by rounds that select entrants. */
  entrants?: readonly Id[] | undefined;
}

/** The games of one round, grouped, in group order; each group's games in the order played. */
export function groupsOf(games: readonly Game[], round: number): [number, Game[]][] {
  const by = new Map<number, Game[]>();
  for (const g of games) {
    if (g.round !== round) continue;
    const list = by.get(g.group);
    if (list) list.push(g);
    else by.set(g.group, [g]);
  }
  return [...by].sort((a, b) => a[0] - b[0]);
}

/** The team that reached `first_to` wins first, or null while nobody has. */
export function seriesWinner(games: readonly Game[], first_to: number): Id | null {
  const wins = new Map<Id, number>();
  for (const g of games) {
    const w = g.result?.[0];
    if (w === undefined) continue;
    const n = (wins.get(w) ?? 0) + 1;
    if (n >= first_to) return w;
    wins.set(w, n);
  }
  return null;
}

/** A group's winner: its series winner, or the first place of its one game. */
export function groupWinner(info: Round, games: readonly Game[]): Id | null {
  if (info.series) return seriesWinner(games, info.series.first_to);
  return games[0]?.result?.[0] ?? null;
}

const unique = (ids: Iterable<Id>): Id[] => [...new Set(ids)];

/**
 * The teams a selection names, one list per group (or per game) of the selected round, in
 * game order. Undecided games contribute nothing, so bands can be read mid-run.
 */
export function select(sel: Selection, ctx: Context): Id[][] {
  if (sel.from === "entrants") {
    if (!ctx.entrants) {
      throw new TourneyError("missing_entrants", "This round needs the entrants in seed order");
    }
    if (sel.seed === undefined) return [[...ctx.entrants]];
    const id = ctx.entrants[sel.seed - 1];
    return id === undefined ? [] : [[id]];
  }
  const info = ctx.format.rounds[sel.round - 1];
  if (!info) return [];
  const groups = groupsOf(ctx.games, sel.round).filter(
    ([group]) => sel.group === undefined || group === sel.group,
  );
  const out: Id[][] = [];
  for (const [, games] of groups) {
    switch (sel.from) {
      case "winner": {
        const w = groupWinner(info, games);
        if (w !== null) out.push([w]);
        break;
      }
      case "teams":
        out.push(unique(games.flatMap((g) => g.teams)));
        break;
      case "game_winners":
        for (const g of games) if (g.result?.[0] !== undefined) out.push([g.result[0]]);
        break;
      case "losers":
        if (info.series) {
          const w = groupWinner(info, games);
          if (w !== null) out.push(unique(games.flatMap((g) => g.teams)).filter((t) => t !== w));
        } else {
          for (const g of games) {
            const result = g.result;
            if (result) out.push(g.teams.filter((t) => !result.includes(t)));
          }
        }
        break;
      case "places":
        for (const g of games) {
          if (g.result) out.push(g.result.slice((sel.first ?? 1) - 1, sel.last ?? info.advance));
        }
        break;
    }
  }
  return out;
}
