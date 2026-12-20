// The overlays over the Dashboard (#983; the Pulse's are `claim-overlay` and the announce group's
// `announce-screen-full`): the Match called bar, and a full-screen Info that keeps the ticker, each
// checked before its shot to cover no box's content.
import { claim, CLAIM_OF, withStats } from "./handed.mjs";

/** The claim of `role` placed in the state, as Moments would have it placed. */
const placed = (s, role, put) => ({
  ...s,
  regions: s.regions.map((r) => (r.role === role ? { ...r, claim: put } : r)),
});

/**
 * A full Info that keeps the ticker: `_full` gives up the ticker's rows along the grid's bottom, as
 * the server places it (src/compose/zone-claims.ts, keptTicker).
 */
function withKeptTicker(s) {
  const card = { ...claim("full", "announcement", { title: "Doors close at 23:00", body: "Thanks for coming", level: "info" }), keep_ticker: true }; // prettier-ignore
  const ticker = s.regions.find((r) => r.role === "ticker");
  if (ticker === undefined) throw new Error("the zone's layout has no ticker to keep");
  const rows = s.layout.grid.rows - ticker.area.rows;
  const out = placed(s, "full", card);
  return {
    ...out,
    regions: out.regions.map((r) => (r.id === "_full" ? { ...r, area: { ...r.area, rows } } : r)),
  };
}

/** The Dashboard's overlay views, each with what it is handed (screens.mjs, `layoutShot`). */
export const OVERLAY_HANDS = {
  "dashboard-claim-overlay": (s) => placed(withStats(s), ...CLAIM_OF["claim-overlay"]),
  "dashboard-claim-full": (s) => withKeptTicker(withStats(s)),
};

/** The rectangles of `selector`, and of every drawn box's widget, as the page lays them out. */
async function boxes(page, selector) {
  await page.waitForSelector(selector, { timeout: 30_000 });
  return page.evaluate((sel) => {
    const rect = (e) => {
      const r = e.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, name: e.className };
    };
    const top = document.querySelector(sel);
    const region = top.parentElement;
    const others = [...document.querySelectorAll(".lanstage-layout > .lanstage-region")]
      .filter((r) => r !== region && getComputedStyle(r).visibility !== "hidden")
      .flatMap((r) => [...r.querySelectorAll(":scope > .lanstage-widget")].map(rect));
    return { top: rect(top), others };
  }, selector);
}

const overlaps = (a, b) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;

/** The Match called bar lies over no box: the boxes give it the grid's last row. */
async function barTakesRoom(page) {
  const { top, others } = await boxes(page, ".lanstage-region--_overlay > .lanstage-widget");
  const under = others.filter((o) => overlaps(top, o)).map((o) => o.name);
  if (under.length > 0) throw new Error(`the Match called bar covers ${under.join(", ")}`);
}

/** A full-screen card that keeps the ticker ends short of it: its frame covered the ticker's text. */
async function fullClearsTicker(page) {
  const { top, others } = await boxes(page, ".lanstage-region--_full > .lanstage-widget");
  const ticker = others.filter((o) => o.name.includes("ticker") && overlaps(top, o));
  if (ticker.length > 0) throw new Error("the full-screen card covers the ticker it keeps");
}

/** Each overlay view's check (clear.mjs). */
export const OVERLAY_CHECKS = {
  "claim-overlay": barTakesRoom,
  "dashboard-claim-overlay": barTakesRoom,
  "dashboard-claim-full": fullClearsTicker,
};
