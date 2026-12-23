/**
 * The hero's side of one place at a time (#787 D7, addition of 2026-11-26; contracts/screen.md,
 * One place at a time): the one-source types another box plays as its only item, which the hero
 * skips, as a box with nothing else to show would otherwise give its turn to its idle logo (the
 * Dashboard's Right now box during the hero's numbers).
 */
import type { RegionView, WidgetView } from "./region.js";

/**
 * The types with one event-wide source that the player keeps in one place (player/src/turns.ts,
 * `ONE_SOURCE`), less food: the hero's food item wins and the food box steps aside (#787 D7).
 */
const ONE_PLACE = new Set(["agenda_timeline", "leaderboard", "now_playing", "stats"]);

/** The tournament a view's standings are of; "" for none named (Moments' standings name none). */
const tournamentOf = (w: WidgetView | undefined): string =>
  typeof w?.view.tournament_id === "string" ? w.view.tournament_id : "";

export function soleElsewhere(regions: readonly RegionView[]): string[] {
  const hero = regions.find((r) => r.role === "hero");
  const boards = new Set(hero?.widgets.filter((w) => w.widget === "leaderboard").map(tournamentOf)); // prettier-ignore
  // Standings are one source per tournament (#1495, D9; #1514), apart only when both name one, as
  // the player has it (turns.ts, sameSource): a box of another tournament's repeats nothing here.
  const repeats = (w: WidgetView | undefined): boolean => {
    const id = tournamentOf(w);
    return w?.widget !== "leaderboard" || boards.size === 0 || id === "" || boards.has("") || boards.has(id); // prettier-ignore
  };
  const types = regions
    .filter((r) => r.role !== "hero")
    .flatMap((r) => {
      const shown = r.order.map((i) => r.widgets[i]);
      const kinds = new Set(shown.map((w) => w?.widget));
      return kinds.size === 1 && shown.every(repeats) ? [...kinds] : [];
    });
  return [...new Set(types)].filter((t): t is string => t !== undefined && ONE_PLACE.has(t));
}
