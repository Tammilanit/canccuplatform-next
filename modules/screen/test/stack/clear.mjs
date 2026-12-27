// The clear spaces of the v8 look on the stack shots (#493; test/stack/screens.mjs and
// preview-shots.mjs): what a mark, a band and a box must keep free, and the hero's panel full
// (#520), checked before the shot.
import { foodFits } from "./food.mjs";
import { timelineFits } from "./timeline-fit.mjs";
import { OVERLAY_CHECKS } from "./overlay-shots.mjs";

/** The indexes of the rectangles in `others` that `rect` overlaps by more than a pixel each way. */
export function overlapping(rect, others) {
  const over = (a, b, lo, hi) => Math.min(a[hi], b[hi]) - Math.max(a[lo], b[lo]) > 1;
  return others.flatMap((o, i) =>
    over(rect, o, "left", "right") && over(rect, o, "top", "bottom") ? [i] : [],
  );
}

/** The Preview mark covers nothing the screen draws: in a corner it sat over the header's logo. */
export async function markCoversNothing(page) {
  const { mark, leaves } = await page.evaluate(() => {
    const box = (e) => {
      const r = e.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, name: e.className };
    };
    const drawn = [...document.querySelectorAll(".lanstage-layout *")].filter(
      // An empty region (the full and overlay layers while nothing claims them) draws nothing.
      (e) =>
        e.childElementCount === 0 &&
        !e.matches(".lanstage-region") &&
        getComputedStyle(e).visibility !== "hidden",
    );
    const el = document.querySelector(".lanstage-preview-mark");
    return { mark: el === null ? null : box(el), leaves: drawn.map(box) };
  });
  if (mark === null) throw new Error("the screen shows no Preview mark");
  const covered = overlapping(mark, leaves).map((i) => leaves[i]?.name);
  if (covered.length > 0) throw new Error(`the Preview mark covers ${covered.join(", ")}`);
}

/** A popped photo and its credit stop above the hero's rotation marks (change 6's clear band). */
async function popKeepsBand(page) {
  const rects = await page.evaluate(() =>
    [".lanstage-widget__pop", ".lanstage-region--hero .lanstage-rotation"].map((s) => {
      const r = document.querySelector(s)?.getBoundingClientRect();
      return r === undefined
        ? null
        : { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    }),
  );
  const [pop, marks] = rects;
  if (pop === null || marks === null) throw new Error("the photo pop shows no pop or no marks");
  if (overlapping(marks, [pop]).length > 0)
    throw new Error("the photo pop's credit runs into the rotation marks");
}

/**
 * What portrait's Right now misses of its figures and peak line (#1665): each stat's figure, and
 * its peak and its mark ("+12 in 10 min"), each null when not drawn, inside the box. A mark takes
 * its stat's peak line (live-marks.css, #1497), so the box needs a peak line of another stat.
 */
export function rightNowMisses(box, stats) {
  const out = (r) =>
    r.top < box.top - 1 || r.bottom > box.bottom + 1 || r.left < box.left - 1 || r.right > box.right + 1; // prettier-ignore
  const misses = [];
  for (const { name, big, peak, mark } of stats) {
    if (big === null) misses.push(`no ${name} figure`);
    for (const [part, r] of [
      ["figure", big],
      ["peak", peak],
      ["mark", mark],
    ])
      if (r !== null && out(r)) misses.push(`the ${name} ${part} runs out of the box`);
    if (mark !== null && peak !== null) misses.push(`the ${name} peak shows beside its mark`);
  }
  if (!stats.some((s) => s.peak !== null)) misses.push("no peak line");
  return misses;
}

/** Portrait's Right now holds its numbers inside its padding, its title off the box's edge. */
async function rightNowFits(page) {
  const fit = await page.evaluate(() => {
    const box = document.querySelector(".lanstage-region--right_now > .lanstage-widget--stats");
    const title = box?.querySelector(".lanstage-widget__title");
    if (box == null || title == null) return null;
    const extent = (el) => {
      if (el === null || el.getClientRects().length === 0) return null;
      if (getComputedStyle(el).visibility === "hidden") return null;
      const { left, right, top, bottom } = el.getBoundingClientRect();
      return { left, right, top, bottom };
    };
    const stats = [...box.querySelectorAll(".lanstage-widget__stat")].map((li) => ({
      name: li.querySelector(".lanstage-widget__meta")?.textContent ?? "a",
      big: extent(li.querySelector(".lanstage-widget__big")),
      peak: extent(li.querySelector(".lanstage-widget__peak")),
      mark: extent(li.querySelector(".lanstage-widget__live-mark")),
    }));
    const pad = parseFloat(getComputedStyle(box).paddingTop);
    const gap = title.getBoundingClientRect().top - box.getBoundingClientRect().top;
    return { over: box.scrollHeight - box.clientHeight, gap, pad, box: extent(box), stats };
  });
  if (fit === null) throw new Error("portrait shows no Right now with its title");
  if (fit.over > 1 || fit.gap < fit.pad - 1)
    throw new Error(
      `Right now overflows its box by ${fit.over} px; its title sits ${fit.gap} px in`,
    );
  const misses = rightNowMisses(fit.box, fit.stats);
  if (misses.length > 0) throw new Error(`portrait's Right now: ${misses.join("; ")}`);
}

/** The hot game says since when it surges (sheet 15). */
async function surgingSince(page) {
  const text = await page.evaluate(
    () => document.querySelector(".lanstage-widget--hot_game .lanstage-widget__since")?.textContent,
  );
  if (!/^Surging since \d\d:\d\d$/.test(text ?? ""))
    throw new Error(`the hot game says ${JSON.stringify(text)}, not since when it surges`);
}

/**
 * The tallest stretch of `panel` that none of `parts` covers, as a share of the panel's height
 * (v8 rule 5: no empty band over a quarter of the large panel, #520).
 */
export function emptiestBand(panel, parts) {
  const height = panel.bottom - panel.top;
  // Negated, so NaN fails too: a share of NaN would pass every bound.
  if (!(height > 0)) throw new Error(`the panel has no height (${height} px)`);
  const spans = parts
    .map((p) => [Math.max(panel.top, p.top), Math.min(panel.bottom, p.bottom)])
    .filter(([top, bottom]) => bottom > top)
    .sort((a, b) => a[0] - b[0]);
  let reached = panel.top;
  let widest = 0;
  for (const [top, bottom] of spans) {
    widest = Math.max(widest, top - reached);
    reached = Math.max(reached, bottom);
  }
  widest = Math.max(widest, panel.bottom - reached);
  return widest / height;
}

/**
 * How far down a band is drawn under its `mask-image`, as a share of its height: to the middle of
 * its fade, where the mask is half opaque (stage.css: opaque to 55 %, gone at the foot). Below
 * that it is more faded than drawn; for a linear fade it is also the band's mean opacity. Only the
 * fully opaque part would count a glow the screen visibly carries further as empty. None of a band
 * whose mask this cannot read, so a fade never passes as filled.
 */
export function drawnShare(mask) {
  if (mask === "" || mask === "none") return 1;
  const fade =
    /^linear-gradient\((?:180deg, |to bottom, )?rgb\(0, 0, 0\) ([\d.]+)%, (?:transparent|rgba\(0, 0, 0, 0\))(?: ([\d.]+)%)?\)$/.exec(
      mask,
    );
  if (fade === null) return 0;
  const [opaque, gone] = [Number(fade[1]), Number(fade[2] ?? 100)];
  return (opaque + gone) / 2 / 100;
}

/**
 * What of the hero's box counts as drawn, from the page's facts on each element: text, images
 * and the art bands, the theme band only down to the middle of its fade (drawnShare). A box that
 * only grows (the when-row) does not count, nor the card's art behind the whole box, nor the
 * motion layers (`lanstage-fx-layer`), which sweep over all of it.
 */
export function drawnParts(elements) {
  return elements.flatMap((e) => {
    if (e.inArt || e.inFx || e.hidden) return [];
    const band = e.classes.includes("lanstage-widget__band");
    if (!band && !e.leaf && !e.text) return [];
    if (!e.classes.includes("lanstage-widget__band--theme")) return [e.extent];
    const { top, bottom } = e.extent;
    return [{ ...e.extent, bottom: top + (bottom - top) * drawnShare(e.mask) }];
  });
}

/**
 * The names of `texts` not drawn whole: running out of `box`, or clamped inside it. A clamp hides
 * a line or more; less than half a letter over is the glyphs' own overhang at a tight line height.
 */
export function cutText(box, texts) {
  return texts
    .filter(
      ({ extent: r, scrollHeight, clientHeight, fontSize }) =>
        r.top < box.top - 1 ||
        r.bottom > box.bottom + 1 ||
        r.left < box.left - 1 ||
        r.right > box.right + 1 ||
        scrollHeight > clientHeight + fontSize / 2,
    )
    .map((t) => t.name);
}

/** The hero's shown box, the first of these found: a claim, else what its rotation shows. */
const HERO = '.lanstage-region[data-role="hero"] > .lanstage-widget';
const HERO_BOX = [`${HERO}.lanstage-is-claim`, `${HERO}.lanstage-is-active`, HERO];

/** The selectors a box's fill limit (fillLimit) reads in the page. */
export const FILL_FACTS = {
  lists:
    ".lanstage-widget--now_playing, .lanstage-widget--top_games, .lanstage-widget--voice_rooms",
  rows: ".lanstage-widget__row",
  numbers: ".lanstage-widget--stats",
};

/**
 * The widest empty band a box may leave down it: a quarter (#980), but 40 % for a list of one or
 * two rows and for Right now's numbers on a portrait screen, which keep the type scale's fixed
 * sizes (#1030, the PO's answer of 2026-12-09).
 */
export function fillLimit({ rows, list, numbers, portrait }) {
  return (list && rows <= 2) || (numbers && portrait) ? 0.4 : 0.25;
}

/** The hero's shown box leaves no empty band over its limit (fillLimit) of its height. */
export async function panelFilled(page) {
  const found = await page.evaluate(
    ([heroBox, facts]) => {
      const box = heroBox.map((s) => document.querySelector(s)).find((e) => e !== null);
      if (box === undefined) return null;
      const extent = (e) => {
        const r = e.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      };
      const elements = [...box.querySelectorAll("*")].map((e) => ({
        extent: extent(e),
        classes: [...e.classList],
        inArt: e.closest(".lanstage-widget__art") !== null,
        inFx: e.closest(".lanstage-fx-layer") !== null,
        hidden: getComputedStyle(e).visibility === "hidden",
        leaf: e.childElementCount === 0,
        text: [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() !== ""),
        mask: getComputedStyle(e).maskImage,
      }));
      const layout = box.closest(".lanstage-layout");
      const fill = {
        list: box.matches(facts.lists),
        rows: box.querySelectorAll(facts.rows).length,
        numbers: box.matches(facts.numbers),
        portrait: layout !== null && layout.clientHeight > layout.clientWidth,
      };
      return { name: box.className, panel: extent(box), elements, fill };
    },
    [HERO_BOX, FILL_FACTS],
  );
  if (found === null) throw new Error("the screen shows no hero box");
  const share = emptiestBand(found.panel, drawnParts(found.elements));
  if (share > fillLimit(found.fill))
    throw new Error(
      `the hero (${found.name}) leaves ${Math.round(share * 100)} % of its height empty in one band`,
    );
}

/** The hero's claim's title and body as drawn, and the screen's unit (screen.css, `--lanstage-u`). */
async function heroTexts(page) {
  const found = await page.evaluate((heroBox) => {
    const box = heroBox.map((s) => document.querySelector(s)).find((e) => e !== null);
    if (box === undefined) return null;
    const extent = (e) => {
      const r = e.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    };
    const texts = ["title", "body"].flatMap((name) => {
      const e = box.querySelector(`.lanstage-widget__${name}`);
      if (e === null) return [];
      const { scrollHeight, clientHeight } = e;
      const fontSize = parseFloat(getComputedStyle(e).fontSize);
      return [{ name, extent: extent(e), scrollHeight, clientHeight, fontSize }];
    });
    const unit = parseFloat(getComputedStyle(box).getPropertyValue("--lanstage-u"));
    return { box: extent(box), texts, unit };
  }, HERO_BOX);
  if (found === null || found.texts.length < 2)
    throw new Error("the hero shows no announcement with a title and a body");
  return found;
}

/** The hero's claim shows its title and body whole, as a showcase that does not grow must. */
export async function showcaseWhole(page) {
  const found = await heroTexts(page);
  const cut = cutText(found.box, found.texts);
  if (cut.length > 0) throw new Error(`the small showcase cuts its ${cut.join(" and ")}`);
}

/**
 * A showcase in a hero that cannot grow draws its title at `units` of the screen's unit or more,
 * `named` the step, its title and body whole (#546). Ambient, out of the type scale, takes the
 * large type (stage.css: a title of 9.3 units). Portrait's hero, a whole screen wide but under
 * 60 % of its height, is a box of the type scale and no large hero (#1030 D5, D6; fit.ts
 * markWide): its claim's title is at the number step, 8 units, as on the Pulse at 1080p, over the
 * hall's floor of 6 % of the short side (#1551).
 */
const showcaseTitle = (units, named) => async (page) => {
  const found = await heroTexts(page);
  const title = found.texts.find((t) => t.name === "title");
  if (title.fontSize < (units - 0.3) * found.unit)
    throw new Error(
      `the showcase's title is ${title.fontSize} px, not ${named} (${units * found.unit} px)`,
    );
  const cut = cutText(found.box, found.texts);
  if (cut.length > 0) throw new Error(`the showcase cuts its ${cut.join(" and ")}`);
};

/**
 * The venue card writes the Wi-Fi name and its password each on one line, never broken inside a
 * word (at a hyphen), so guests type what the screen says (#546). The card may wait for its turn.
 */
export async function venueOnOneLine(page) {
  await page.waitForSelector(".lanstage-widget--venue_info .lanstage-widget__name", {
    timeout: 30_000,
  });
  const broken = await page.evaluate(() =>
    ["name", "password"].filter((part) => {
      const e = document.querySelector(`.lanstage-widget--venue_info .lanstage-widget__${part}`);
      if (e === null) return false;
      const range = document.createRange();
      range.selectNodeContents(e);
      return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1;
    }),
  );
  if (broken.length > 0)
    throw new Error(`the venue card breaks its Wi-Fi ${broken.join(" and ")} across lines`);
}

/** Each view's check, run once it has drawn. */
export const CLEAR_CHECKS = {
  "claim-food-open-long": foodFits,
  "claim-food-last-call-long": foodFits,
  "claim-food-on-the-way-long": foodFits,
  "claim-food-long": foodFits,
  "photo-pop": popKeepsBand,
  "portrait-right-now": rightNowFits,
  "claim-hero": surgingSince,
  // Pinned on the coming hours (handed.mjs, withComingHours), so they are drawn at any hour.
  "coming-hours": timelineFits,
  // The Dashboard's narrow hero draws the line, as a stair, for the run of show's names too: a
  // long one ends in "…" at the floor (#1088, brief E; was the day schedule, #981).
  "dashboard-coming-hours": (page) => timelineFits(page, "line"),
  "dashboard-coming-hours-short": (page) => timelineFits(page, "line"),
  "dashboard-showcase": panelFilled,
  "dashboard-showcase-small": showcaseWhole,
  "portrait-showcase": showcaseTitle(8, "the number step"),
  "ambient-showcase": showcaseTitle(9.3, "the large type"),
  ...OVERLAY_CHECKS,
};
