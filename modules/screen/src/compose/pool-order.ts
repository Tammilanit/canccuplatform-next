/**
 * A pool box's order for one cycle (contracts/screen.md, The pool; #923 D6). Taking turns through
 * the cycle keeps today's freshness rule: the one shown longest ago comes next. A weight says how
 * often a widget comes in one cycle, never how long it shows. Pure and seeded only by the zone and
 * the box, so every screen of a zone gets the same order.
 */

export interface Weighted {
  /** The widget's index in the region's `widgets`. */
  index: number;
  kind: string;
  /** 1–3: how many turns a cycle. */
  weight: number;
}

/** Smooth weighted round-robin: each comes `weight` times, its repeats spread over the cycle. */
function spread(entries: readonly Weighted[]): Weighted[] {
  const total = entries.reduce((sum, e) => sum + e.weight, 0);
  const current = entries.map(() => 0);
  const out: Weighted[] = [];
  for (let n = 0; n < total; n++) {
    let best = 0;
    entries.forEach((e, i) => {
      current[i] = (current[i] as number) + e.weight;
      // Ties go to the earlier entry: the catalogue's order.
      if (current[i] > (current[best] as number)) best = i;
    });
    current[best] = (current[best] as number) - total;
    out.push(entries[best] as Weighted);
  }
  return out;
}

/**
 * No two of a kind back to back, the cycle's wrap included: the cycle is laid again turn by turn,
 * each time the earliest remaining turn of another kind than the last one (and, for the last
 * turn, than the first). Where none is left (one kind only, or too many of one), the earliest.
 */
function varied(cycle: readonly Weighted[]): Weighted[] {
  const left = [...cycle];
  const out: Weighted[] = [];
  while (left.length > 0) {
    const last = out[out.length - 1]?.kind;
    const first = out[0]?.kind;
    const ok = (e: Weighted) => e.kind !== last && (left.length > 1 || e.kind !== first);
    const at = Math.max(0, left.findIndex(ok));
    out.push(...left.splice(at, 1));
  }
  // The wrap: a last turn of the first one's kind moves in between two turns it differs from.
  const n = out.length;
  if (n > 2 && out[n - 1]?.kind === out[0]?.kind) {
    const tail = out[n - 1] as Weighted;
    for (let i = 1; i < n - 1; i++) {
      if (out[i - 1]?.kind !== tail.kind && out[i]?.kind !== tail.kind) {
        out.splice(n - 1, 1);
        out.splice(i, 0, tail);
        break;
      }
    }
  }
  return out;
}

/** mulberry32's string hash, as seeded.ts seeds a shuffle. */
function hash(seed: string): number {
  let h = 1779033703;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
  return h >>> 0;
}

/**
 * The box's cycle as indices into its widgets (an index may repeat), started at a place of its
 * own (`seed`: zone key and region id), so two boxes with one pool do not turn in step.
 */
export function poolOrder(entries: readonly Weighted[], seed: string): number[] {
  const kept = entries.filter((e) => e.weight > 0);
  if (kept.length === 0) return [];
  const cycle = varied(spread(kept));
  const start = hash(seed) % cycle.length;
  return [...cycle.slice(start), ...cycle.slice(0, start)].map((e) => e.index);
}
