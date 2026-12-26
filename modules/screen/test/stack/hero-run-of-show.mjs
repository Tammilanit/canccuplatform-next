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
      const dwell = agendaDwell(r.widgets[countdown].dwell_seconds);
      const widgets = r.widgets.map((w, i) => (i === agenda ? { ...w, dwell_seconds: dwell } : w));
      return { ...r, widgets, order: [agenda, countdown], rotation: "sequence" };
    }),
  };
}

// When the page's first state was asked for: the run of show's turn starts just before it.
let pageFrom = 0;
withRunOfShow.serve = async () => {
  pageFrom = Date.now();
};

/**
 * The run of show's dwell (s, not whole) that starts its turn a second before the page asked for
 * its first state and holds it about an hour. The player counts a sequence's cycles from the epoch
 * (`shownAt`, player/src/rotation.ts) on the server's clock, which is this host's, so the cycle is
 * cut to divide that instant; it is the same for every state handed to one page, or a later one
 * would move the turn under the shot.
 */
function agendaDwell(countdownSeconds) {
  if (pageFrom === 0) pageFrom = Date.now();
  const start = pageFrom - 1000;
  const cycles = Math.round(start / ((3600 + countdownSeconds) * 1000));
  return start / cycles / 1000 - countdownSeconds;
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

/**
 * The night's last item ahead (#1613): the lone card, with a short and with a long title, as the
 * stack's demo day has many items. Each takes the largest step its title fits whole at, in two
 * lines at most, as large as its time (player/src/agenda-fit.ts, LONE).
 */
export const LONE_VIEWS = {
  [`${VIEW}-lone`]: "Pub quiz",
  [`${VIEW}-lone-long`]: "Demo Game Cup grand final, best of three, on the main stage",
};

/** The run of show held as above, its rows cut to its next item, named `name`. */
export function withLoneRunOfShow(name) {
  const change = (s) => {
    const held = withRunOfShow(s);
    const lone = (view) => {
      const rows = [...(view.items ?? []), ...(view.later ?? [])];
      const next = rows.find((r) => r.state === "next" || r.state === "delayed");
      if (next === undefined) throw new Error("the demo's run of show has no next item");
      return { ...view, heading: "Coming next", items: [{ ...next, name }], later: [] };
    };
    return {
      ...held,
      regions: held.regions.map(
        (r) =>
        r.role !== "hero"
          ? r
          : { ...r, widgets: r.widgets.map((w) => (w.widget === "agenda_now" ? { ...w, view: lone(w.view) } : w)) }, // prettier-ignore
      ),
    };
  };
  return Object.assign(change, { serve: withRunOfShow.serve });
}
