/**
 * The catalogue's order (contracts/games.md, The order; D4, D6, D9): Main games in their order,
 * then player-time here since the statistics' reset (the bot's read), then followers (Notify's
 * read), then the previous event's order as the clone took it, then the name. The first event of
 * a series has no snapshot; a read that does not answer drops its key and keeps the rest.
 */
import type { Entry } from "./model.js";

export interface OrderInputs {
  played: Map<string, number> | null;
  followers: Map<string, number> | null;
  snapshot: string[];
}

export function ordered(games: Entry[], o: OrderInputs): Entry[] {
  const place = new Map(o.snapshot.map((id, i) => [id, i]));
  const name = (e: Entry) => (e.own_name ?? e.name).toLowerCase();
  const key = (e: Entry): [number, number, number, number] => [
    e.featured_position ?? Number.MAX_SAFE_INTEGER,
    -(o.played?.get(e.id) ?? 0),
    -(o.followers?.get(e.id) ?? 0),
    place.get(e.id) ?? Number.MAX_SAFE_INTEGER,
  ];
  return [...games].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i += 1) {
      const d = (ka[i] as number) - (kb[i] as number);
      if (d !== 0) return d;
    }
    const na = name(a);
    const nb = name(b);
    return na < nb ? -1 : na > nb ? 1 : a.id < b.id ? -1 : 1;
  });
}
