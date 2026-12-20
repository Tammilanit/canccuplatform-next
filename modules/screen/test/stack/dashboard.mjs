// The Dashboard's own checks on its stack shots (#405, #416; test/stack/screens.mjs): the boxes a
// missing source gives away, the showcase's strips, and statistics that never run together.
import { screenStill } from "../../../../packages/ui/src/layout-guard.ts";

/**
 * Dashboard before the bot's data (contracts/screen.md, Boxes waiting for their source, and The
 * pool, Waiting boxes): a box of statistics with nothing of its own takes the zone's pool only
 * while the screen has a live widget to spare for it (#923 D9); the others wait, and while all four
 * wait the hero fills their cells as for a showcase. Right now stays drawn, since its check-ins
 * come from Notify (#443); a pool box, it shows its number on its own turns (D4, Q5), not on all.
 * No logo out of the header, no box drawn empty and no widget twice (D11). The one number, when
 * shown, stands centred in its box, whichever box shows it (v8 rule 5): a box stretched over two
 * thirds of the screen once held it in a corner.
 */
export async function boxesGivenAway(page) {
  const drawn = await page.evaluate(() => {
    const box = (sel) => document.querySelector(sel)?.getBoundingClientRect() ?? null;
    const statBox = document.querySelector(".lanstage-region > .lanstage-widget--stats")?.parentElement ?? null;
    const [frame, hero, stat, stats] = [
      box(".lanstage-layout"),
      box(".lanstage-region--hero"),
      statBox?.querySelector(".lanstage-widget__stat")?.getBoundingClientRect() ?? null,
      statBox?.getBoundingClientRect() ?? null,
    ];
    const middle = (r) => r.left + r.width / 2;
    const content = [...document.querySelectorAll(".lanstage-layout > .lanstage-region:not([hidden])")]
      .filter((r) => !["header", "ticker", "full", "overlay"].includes(r.dataset.role ?? ""))
      .map((r) => r.querySelector(":scope > .lanstage-widget.lanstage-is-active")?.className.match(/lanstage-widget--([a-z_]+)/)?.[1] ?? "");
    return {
      waiting: document.querySelectorAll(".lanstage-region--top_games, .lanstage-region--online, .lanstage-region--voice").length,
      shown: content,
      stats: document.querySelectorAll(".lanstage-region > .lanstage-widget--stats").length,
      logos: document.querySelectorAll('.lanstage-region:not([data-role="header"]) > .lanstage-widget--logo').length,
      heroGrown: frame !== null && hero !== null && hero.width > frame.width / 2 && hero.height > frame.height / 2,
      centred: stat !== null && stats !== null && Math.abs(middle(stat) - middle(stats)) < stats.width * 0.05,
    };
  }); // prettier-ignore
  const { shown } = drawn;
  const wrong =
    drawn.stats > 1 ||
    drawn.logos > 0 ||
    (drawn.stats === 1 && !drawn.centred) ||
    shown.includes("") ||
    new Set(shown).size !== shown.length ||
    (drawn.waiting === 0 && !drawn.heroGrown);
  if (wrong) throw new Error(`the Dashboard before the bot's data: ${JSON.stringify(drawn)}`);
}

/** A strip's countdown says what it counts down to: its name drawn whole inside the strip. */
export async function stripNamesCountdown(page) {
  const sel = ".lanstage-region--rail > .lanstage-widget--countdown.lanstage-is-active";
  await page.waitForSelector(sel, { timeout: 40_000 });
  const fits = await page.$eval(sel, (card) => {
    const name = card.querySelector(".lanstage-widget__headline");
    if (name === null || name.textContent.trim() === "") return false;
    const [c, n] = [card.getBoundingClientRect(), name.getBoundingClientRect()];
    return n.height > 0 && n.top >= c.top && n.bottom <= c.bottom;
  });
  if (!fits) throw new Error("the showcase's rail strip draws its countdown without its name");
}

/**
 * Every region drawn whole (#532, #535): none mid-crossfade (player/src/screen.ts, `enter`), where
 * the outgoing and incoming widgets lie on top of each other and a shot shows both, and the rail,
 * which turns on its own clock, one widget with nothing in it still moving: a fade or a
 * motion-layer flap (player/src/motion.ts). Endless animations, a ticker's crawl or a spotlight's
 * glow, never end and are part of the frame. A finished animation that fills forwards (a theme's
 * `both`, the level-up demo's rise) stays in `getAnimations()` holding its last frame, so only a
 * running one counts. Runs in the page, so it closes over nothing.
 */
export function drawnWhole(doc = document) {
  if (
    doc.querySelector(
      ".lanstage-region > .lanstage-slot--in, .lanstage-region > .lanstage-slot--out",
    )
  )
    return false;
  const rail = doc.querySelector(".lanstage-region--rail");
  if (rail === null) return true;
  const shown = [...rail.children].filter((el) => el.classList.contains("lanstage-widget"));
  if (shown.length > 1) return false;
  const moving = shown[0]?.getAnimations({ subtree: true }) ?? [];
  // An endless one never ends, and one of 3 s or more is no turn but a hold's own motion (the run
  // of show's turn line fills across its page's 12 s, #1088), as packages/ui's screenStill says.
  return moving.every((a) => {
    const t = a.effect?.getTiming();
    return a.playState !== "running" || t?.iterations === Infinity || !(Number(t?.duration) < 3000);
  });
}

/** Until `drawnWhole`: the last wait before every rail shot (screens.mjs, `settle`). */
export async function turnsSettled(page) {
  await page.waitForFunction(drawnWhole, undefined, { timeout: 10_000 });
}

/**
 * Each statistic's number, arrow and label clear of the next one's (#416): in equal columns a long
 * number ran into its neighbour, and in a showcase strip the labels were drawn over the numbers.
 * An item's extent is what it draws, which may spill past its own box.
 */
export async function statsApart(page) {
  await page.waitForSelector(".lanstage-widget--stats .lanstage-widget__trend--up");
  // The player fits the numbers on its next tick after a theme face loads or the data changes
  // (fit.ts statsCrowded), so a measure taken in between sees the step before it: measure again
  // for a few ticks, and only the last one counts.
  let problems = [];
  for (let tries = 0; tries < 6; tries += 1) {
    problems = await crowdedNow(page);
    if (problems.length === 0) return;
    await page.waitForTimeout(1000);
  }
  throw new Error(`the Dashboard's statistics run together: ${problems.join("; ")}`);
}

async function crowdedNow(page) {
  const { boxes, u } = await page.evaluate(() => {
    // What is drawn: the text runs and the arrows. The number and its label are flex items as
    // wide as their column, so their own boxes say nothing about the text in them.
    const extent = (item) => {
      const walk = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
      const rects = [...item.querySelectorAll(".lanstage-widget__trend")].map((a) => a.getBoundingClientRect());
      for (let text = walk.nextNode(); text !== null; text = walk.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(text);
        rects.push(range.getBoundingClientRect());
      }
      const drawn = rects.filter((r) => r.width > 0);
      return {
        left: Math.min(...drawn.map((r) => r.left)), right: Math.max(...drawn.map((r) => r.right)),
        top: Math.min(...drawn.map((r) => r.top)), bottom: Math.max(...drawn.map((r) => r.bottom)),
      };
    };
    const items = (box) => [...box.querySelectorAll(".lanstage-widget__stat")].map(extent);
    const unit = getComputedStyle(document.querySelector(".lanstage-layout > *")).getPropertyValue("--lanstage-u");
    return { boxes: [...document.querySelectorAll(".lanstage-widget--stats")].map(items), u: parseFloat(unit) };
  }); // prettier-ignore
  if (!(u > 0)) throw new Error("the layout's --lanstage-u is not a length");
  return crowded(boxes, u);
}

/**
 * The pairs of statistics on one line (their extents share some height) less than `gap` apart,
 * an overlap being a negative distance; one wrapped to a line of its own is apart, even when the
 * content boxes of the two rows overlap a little.
 */
export function crowded(boxes, gap) {
  const problems = [];
  boxes.forEach((items, b) => {
    items.forEach((p, i) => {
      items.slice(i + 1).forEach((q, k) => {
        // Extents are the text's content boxes, which a condensed face makes taller than its
        // glyphs: two rows of a grid overlap by a tenth of a row without a mark touching (the
        // esports Dashboard's two over one, #1023). A line shares more than that.
        const shared = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
        const oneLine = shared > 0.1 * Math.min(p.bottom - p.top, q.bottom - q.top);
        const apart = Math.max(q.left - p.right, p.left - q.right);
        if (oneLine && apart < gap)
          problems.push(
            `box ${b + 1}, items ${i + 1} and ${i + k + 2}: ${Math.round(apart)} px apart`,
          );
      });
    });
  });
  return problems;
}

/**
 * Each graph the screen shows draws its value scale and its hours (#523): three gridlines or more
 * with their values, and at least one hour named, all inside the graph's card. The top line sits
 * on the bars' box's top and the "0" line on the bars' feet, within 2 px, or the scale misreads
 * every bar (#524). Answers how many graphs it found, so a strip can tell that one of its frames
 * held one.
 */
export async function graphsScaled(page) {
  const graphs = await page.evaluate(() =>
    [...document.querySelectorAll(".lanstage-widget.lanstage-is-active .lanstage-widget__graph")].map((graph) => {
      const card = graph.closest(".lanstage-widget").getBoundingClientRect();
      const inside = (el) => {
        const r = el.getBoundingClientRect();
        return el.textContent.trim() !== "" && r.width > 0 && r.left >= card.left - 1 &&
          r.right <= card.right + 1 && r.top >= card.top - 1 && r.bottom <= card.bottom + 1;
      };
      const count = (sel) => [...graph.querySelectorAll(sel)].filter(inside).length;
      const middle = (el) => {
        const r = el.getBoundingClientRect();
        return (r.top + r.bottom) / 2;
      };
      const lines = [...graph.querySelectorAll(".lanstage-widget__gridline")];
      const feet = Math.max(...[...graph.querySelectorAll(".lanstage-widget__point")].map((p) => p.getBoundingClientRect().bottom));
      const top = graph.getBoundingClientRect().top + parseFloat(getComputedStyle(graph).paddingTop);
      return {
        lines: count(".lanstage-widget__gridline"), hours: count(".lanstage-widget__hour"),
        topOff: lines.length ? Math.round(middle(lines[0]) - top) : null,
        baseOff: lines.length ? Math.round(middle(lines[lines.length - 1]) - feet) : null,
      };
    }),
  ); // prettier-ignore
  // One peak on the Dashboard, Right now's (#918): the graph shows its scale instead.
  if ((await page.$(".lanstage-widget--activity_graph .lanstage-widget__peak")) !== null)
    throw new Error("the activity graph draws a peak of its own beside Right now's");
  const bare = graphs.filter((g) => g.lines < 3 || g.hours < 1);
  if (bare.length > 0)
    throw new Error(`a graph without its scale or hours: ${JSON.stringify(bare)}`);
  const off = graphs.filter((g) => Math.abs(g.topOff) > 2 || Math.abs(g.baseOff) > 2);
  if (off.length > 0)
    throw new Error(`a graph whose gridlines miss their values (px): ${JSON.stringify(off)}`);
  return graphs.length;
}

/**
 * The hero's turn inside its box (#918): nothing above the box's padding, as the art band once ran
 * past the top edge, cut off, and nothing under the rotation bar at its foot.
 */
export async function heroInItsBox(page) {
  // The player fits a countdown to its box on its next tick after a font or a text arrives
  // (`fitAll` in screen.ts's once-a-second tick; a face's load only bumps fit.ts's measureEpoch),
  // so a measure taken in between reads the fit before it, with the name on two lines past the
  // box, at the hours the demo's next item has a long name (#1023). So the fonts and a still
  // screen first, then measure again for a few ticks, as statsApart does: only the last counts.
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(screenStill, undefined, { timeout: 20_000, polling: 250 });
  let out = [];
  for (let tries = 0; tries < 6; tries += 1) {
    out = await heroOutside(page);
    if (out.length === 0) return;
    await page.waitForTimeout(1000);
  }
  throw new Error(`the Dashboard's hero leaves its box: ${out.join("; ")}`);
}

/** What the hero's active card draws outside its box, one line each. */
async function heroOutside(page) {
  return page.evaluate(() => {
    const hero = document.querySelector(".lanstage-region--hero");
    const card = hero?.querySelector(":scope > .lanstage-widget.lanstage-is-active:not(.lanstage-is-claim)");
    if (!hero || !card) return [];
    const box = card.getBoundingClientRect();
    const top = box.top + parseFloat(getComputedStyle(card).paddingTop) - 1;
    const bar = hero.querySelector(":scope > .lanstage-rotation")?.getBoundingClientRect().top ?? Infinity;
    // The theme's glow band drawn as the card's ground (box-fill.css, #980) lies under all of
    // it, padding and turn marks too; what is drawn on the card keeps in the box.
    const ground = (el) => el.matches(".lanstage-widget__band--theme") && getComputedStyle(el).position === "absolute";
    return [...card.children]
      .filter((el) => !ground(el))
      .map((el) => [el.className, el.getBoundingClientRect()])
      .filter(([, r]) => r.height > 0 && (r.top < top || r.bottom > bar + 1))
      .map(([name, r]) => `${name}: ${Math.round(r.top)}–${Math.round(r.bottom)} px, box from ${Math.round(top)}, bar at ${Math.round(bar)}`);
  }); // prettier-ignore
}
