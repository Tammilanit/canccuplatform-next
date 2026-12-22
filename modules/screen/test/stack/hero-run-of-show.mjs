// The run of show in the Hero layout's hero (#1439): the pool deals it that 12 × 10 box for one
// 45 s turn of the Director's cycle, and the `hero` layout shot measured its Next page only when
// its clock fell there, 41 % of the box empty. Held here on that turn, its Next page is shot
// every run: grown into the box, its footer above the turn bar, the band's idle logo whole.
import { panelFilled } from "./clear.mjs";
import { settle } from "./screen-waits.mjs";

export const VIEW = "hero-run-of-show";
const HERO = '.lanstage-region[data-role="hero"] > .lanstage-widget';

/** The hero's rotation as the server composes it, held on its run of show, a countdown after it. */
export function withRunOfShow(s) {
  return {
    ...s,
    regions: s.regions.map((r) => {
      if (r.role !== "hero") return r;
      const live = (type) => r.widgets.findIndex((w) => w.widget === type && w.view.empty !== true);
      const [agenda, countdown] = [live("agenda_now"), live("countdown")];
      if (agenda < 0 || countdown < 0) throw new Error("the hero's pool has no run of show or countdown"); // prettier-ignore
      // An hour's turn from now: the run of show stays while the shot waits for its Next page.
      const widgets = r.widgets.map((w, i) => (i === agenda ? { ...w, dwell_seconds: 3600 } : w));
      const started = new Date().toISOString();
      return { ...r, widgets, order: [agenda, countdown], rotation: "sequence", cycle_started_at: started }; // prettier-ignore
    }),
  };
}

/**
 * The Next page from its start, settled, and filled: the pages turn on the clock (Next 12 s,
 * Hours 10 s; player/src/run-of-show.ts), so the shot follows the Hours page into a fresh Next.
 */
export async function runOfShowFilled(page) {
  await page.waitForSelector(`${HERO}--agenda_timeline.lanstage-is-active`, { timeout: 30_000 });
  await page.waitForSelector(`${HERO}--agenda_now.lanstage-is-active`, { timeout: 30_000 });
  await settle(page);
  await panelFilled(page);
}
