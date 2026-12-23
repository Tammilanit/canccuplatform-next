/**
 * One place at a time (#787 D7): what a drawn claim covers, no other region repeats. A box tied to
 * another tournament than the claim's (its view's `tournament_id`, #1495, D9) is no repeat.
 */
import type { RegionView } from "./build.js";
import type { Override } from "./claims.js";
import type { Role } from "./layouts.js";

type Covers = Pick<Override, "covers" | "covers_tournament">;
type Entry = { widget: string; view: Record<string, unknown> } | undefined;

function coveredBy(o: Covers): (w: Entry) => boolean {
  const other = (v: Record<string, unknown>) =>
    o.covers_tournament !== undefined &&
    typeof v.tournament_id === "string" &&
    v.tournament_id !== o.covers_tournament;
  return (w) => w !== undefined && o.covers.includes(w.widget) && !other(w.view);
}

/** `out` with the covered widgets of each drawn claim emptied and out of the turns, in place. */
export function leaveCovered(
  out: RegionView[],
  placed: readonly { o: Covers; role: Role; hidden: boolean }[],
  regionOf: ReadonlyMap<Role, number>,
): void {
  for (const { o, role, hidden } of placed) {
    if (hidden || o.covers.length === 0) continue;
    const own = regionOf.get(role);
    const covered = coveredBy(o);
    out.forEach((r, i) => {
      if (i === own || !r.widgets.some(covered)) return;
      // Out of the turns too, as an empty one is (build.ts): every screen of the zone drops it alike.
      out[i] = {
        ...r,
        order: r.order.filter((n) => !covered(r.widgets[n])),
        widgets: r.widgets.map((w) =>
          covered(w) ? { ...w, view: { ...w.view, empty: true } } : w,
        ),
      };
    });
  }
}
