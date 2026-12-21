/**
 * The food box's look (player/src/food.css; #643, #771): its lead says what the first order's
 * status says, so that status steps aside; Moments' pizza claim on the ticker is one line in the
 * box's words, never the lead's large time in a one-row band; the sheet loads with the player.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (file: string) =>
  readFileSync(new URL(`../player/src/${file}`, import.meta.url), "utf8");
// The ticker's claim moved to its own file (food-ticker.css, the file-size rule), loaded after.
const rules = (read("food.css") + read("food-ticker.css")).replace(/\/\*[\s\S]*?\*\//g, "");

/** Every rule body whose selector list holds `selector` exactly. */
function rulesOf(selector: string): string {
  const out: string[] = [];
  for (const m of rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = (m[1] ?? "").split(",").map((s) => s.replace(/\s+/g, " ").trim());
    if (selectors.includes(selector)) out.push(m[2] ?? "");
  }
  return out.join("\n");
}

const BOX = ".lanstage-widget--food_status";
const TICKER = `.lanstage-region[data-role="ticker"] > ${BOX}`;

describe("food.css", () => {
  it("loads with the player", () => {
    expect(read("main.ts")).toContain('import "./food.css";\nimport "./food-ticker.css";');
  });

  // #982: in the hero the countdown stood between the lead and the first row, so a rule on the
  // lead's next sibling missed it and the status said the lead's words again. The server says
  // what each row adds (`detail_text`); the box draws that, the ticker's one line the status.
  it("draws each row's detail in the box and its status only on the ticker", () => {
    expect(rules).not.toMatch(/__lead\s*\+/);
    // Anywhere the box is drawn, beside an announcement too (the aside is in no region of its own);
    // a row's status only, so a theme's template that prints one in `__meta` keeps it (#1256),
    // and only where the row's detail or the lead says it (#1329: player-food-meta.browser.test.ts).
    for (const row of [
      ".lanstage-widget__row:where(:has(> .lanstage-widget__detail))",
      ".lanstage-widget__row:where(.lanstage-widget__lead ~ :not(.lanstage-widget__row ~ *))",
    ])
      expect(rulesOf(`${BOX} ${row} .lanstage-widget__meta`)).toMatch(/display:\s*none;/);
    expect(rulesOf(`${BOX} .lanstage-widget__row .lanstage-widget__meta`)).not.toMatch(
      /display:\s*none;/,
    );
    expect(rulesOf(`${BOX} .lanstage-widget__meta`)).not.toMatch(/display:\s*none;/);
    expect(rulesOf(`${TICKER} .lanstage-widget__meta`)).toMatch(/display:\s*inline;/);
    expect(rulesOf(`${TICKER} .lanstage-widget__detail`)).toMatch(/display:\s*none;/);
    expect(rulesOf(`${BOX} .lanstage-widget__row .lanstage-widget__detail`)).toMatch(/font-size:/);
  });

  // #982: "On the way · about" over 14:02 and a bare 15:05: each time says what it is, on its line.
  it("sets each time's label on the line of its time, and the countdown's only in the hero", () => {
    expect(rulesOf(`${BOX} .lanstage-widget__label`)).not.toMatch(/display:\s*block;/);
    expect(rulesOf(`${BOX} .lanstage-widget__big`)).not.toMatch(/display:\s*block;/);
    const clock = `.lanstage-region:not([data-role="hero"]) .lanstage-widget--food_status .lanstage-widget__clock`;
    expect(rulesOf(clock)).toMatch(/display:\s*none;/);
    expect(
      rulesOf(`.lanstage-region[data-role="hero"] > ${BOX} .lanstage-widget__clock-label`),
    ).toMatch(/color:\s*var\(--lanstage-color-text-muted\);/);
  });

  it("marks the box with a pizza in the theme's colours", () => {
    const mark = rulesOf(`${BOX} .lanstage-widget__title::before`);
    expect(mark).toMatch(/background:\s*var\(--lanstage-color-[a-z-]+\);/);
    expect(mark).toMatch(/mask:\s*url\("data:image\/svg\+xml,/);
  });

  // #775: "collect at Entrance table" and a long pizzeria name ran into the QR's half.
  it("wraps a long word inside the box, wherever it stands but the ticker's one line", () => {
    expect(rulesOf(`.lanstage-region:not([data-role="ticker"]) > ${BOX}`)).toMatch(
      /overflow-wrap:\s*anywhere;/,
    );
    // A long pizzeria name wraps too, never cut with an ellipsis: the fit makes room for it.
    expect(rulesOf(`${BOX} .lanstage-widget__name`)).not.toMatch(/white-space|text-overflow/);
  });

  it("steps its type down with the fit (fit-text.ts), never under 27 px at 1080p (2.8 units)", () => {
    const stepped = (base: number, floor = 2.8) =>
      new RegExp(
        `font-size:\\s*max\\(${floor} \\* var\\(--lanstage-u\\), calc\\(${base} \\* var\\(--lanstage-u\\) \\* var\\(--lanstage-fit, 1\\)\\)\\);`,
      );
    expect(rulesOf(`${BOX} .lanstage-widget__title`)).toMatch(stepped(3.4));
    expect(rulesOf(`${BOX} .lanstage-widget__label`)).toMatch(stepped(3.4));
    expect(rulesOf(`${BOX} .lanstage-widget__big`)).toMatch(stepped(7.4, 4.4));
    expect(rulesOf(`${BOX} .lanstage-widget__name`)).toMatch(stepped(4.4));
    expect(rulesOf(`${BOX} .lanstage-widget__row .lanstage-widget__meta`)).toMatch(stepped(3.4));
    expect(read("fit-text.ts")).toContain('`.lanstage-region:not([data-role="ticker"]) > ${FOOD}`');
  });

  it("shows two orders at most in the venue rail, so a long status never pushes one half out", () => {
    const third = `.lanstage-region[data-role="venue_rail"] > ${BOX} .lanstage-widget__row ~ .lanstage-widget__row ~ .lanstage-widget__row`;
    expect(rulesOf(third)).toMatch(/display:\s*none;/);
  });

  // #775: the cue's frame sat on the region, 4 units inside the claimed box that reached into the
  // QR's half. #779: the two parts are cards of their own, so the box is its region, and the frame
  // on the region is the box's.
  it("draws the venue rail's parts as cards of their own, the box its region: one frame", () => {
    const rail = read("rail.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(rail).not.toMatch(
      /\.lanstage-region--venue_rail(-2)? > \.lanstage-widget|\.lanstage-cue/,
    );
    // The seam moves the regions themselves, the gap between them kept; a rail that is not split
    // keeps to its column. Both edges hang on one condition, so they move together in any order.
    const split = String.raw`\.lanstage-layout:has\(> \.lanstage-region--venue_rail-2:not\(\[hidden\]\)\) > `;
    expect(rail).toMatch(
      new RegExp(
        String.raw`${split}\.lanstage-region--venue_rail \{\s*margin-right: calc\(-1 \* var\(--lanstage-venue-seam\)\);\s*\}`,
      ),
    );
    expect(rail).toMatch(
      new RegExp(
        String.raw`${split}\.lanstage-region--venue_rail-2 \{\s*margin-left: var\(--lanstage-venue-seam\);\s*\}`,
      ),
    );
    expect(rail).not.toMatch(/^\s*\.lanstage-region--venue_rail(-2)?(:has\([^)]*\))? \{\s*margin/m);
  });

  it("draws the claim on the ticker as one row: no lead, no QR, the status shown again", () => {
    expect(rulesOf(TICKER)).toMatch(/flex-direction:\s*row;/);
    expect(rulesOf(`${TICKER} .lanstage-widget__lead`)).toMatch(/display:\s*none;/);
    expect(rulesOf(`${TICKER} .lanstage-widget__qr`)).toMatch(/display:\s*none;/);
    expect(rulesOf(`${TICKER} .lanstage-widget__meta`)).toMatch(/display:\s*inline;/);
  });

  // #775 review: the box's wrap and fit are not the ticker's; its one line ends a long name with an
  // ellipsis, and its label is the ticker's own size.
  it("keeps the claim on the ticker one line: a long name ends with an ellipsis", () => {
    const name = rulesOf(`${TICKER} .lanstage-widget__name`);
    expect(name).toMatch(/overflow:\s*clip;/);
    expect(name).toMatch(/text-overflow:\s*ellipsis;/);
    expect(name).toMatch(/white-space:\s*nowrap;/);
    expect(rulesOf(`${TICKER} .lanstage-widget__title`)).toMatch(
      /font-size:\s*calc\(3\.4 \* var\(--lanstage-u\)\);/,
    );
  });
});

describe("food.css, the claim's headings (#1006)", () => {
  it("keeps the heading of Food's claim at kicker size on the full stage too", () => {
    expect(
      rulesOf(
        `.lanstage-region--_full > .lanstage-widget${BOX}.lanstage-is-claim > .lanstage-widget__title`,
      ),
    ).toMatch(/font-size:\s*calc\(4\.1 \* var\(--lanstage-u\)\)/);
  });

  it("sizes the pizzeria headline on the ticker like the old title", () => {
    expect(rulesOf(`${TICKER} .lanstage-widget__headline`)).toMatch(
      /font-size:\s*calc\(3\.4 \* var\(--lanstage-u\)\)/,
    );
  });

  it("puts the aside's heading rule in the base layer, outside the video block", () => {
    const claims = read("claims.css");
    expect(claims).toMatch(
      /\}\s*\n\s*@layer lanstage-base \{\s*\n\s*\/\* A full announcement's column/,
    );
  });
});

describe("food.css, the hero's two views (#1183, #1226)", () => {
  const HERO = `.lanstage-region[data-role="hero"] > ${BOX}`;
  const turn = rulesOf(`.lanstage-layout:not([data-motion="none"]) ${HERO} > *`);
  const hidden = rulesOf(`${HERO}:not(.lanstage-food--join) > .lanstage-widget__join`);
  const fade = Number(/opacity (\d+)ms/.exec(turn)?.[1]);

  // #1226: `visibility 0s` hid the outgoing view at once, so only the incoming one faded.
  it("cross-fades both ways: the hidden view's visibility waits for its fade-out", () => {
    expect(fade).toBeGreaterThan(0);
    expect(hidden).toMatch(/visibility:\s*hidden;/);
    const delay = /--lanstage-food-hide-after:\s*(\d+)ms;/.exec(hidden)?.[1];
    expect(Number(delay)).toBe(fade);
    expect(turn).toMatch(/visibility 0s var\(--lanstage-food-hide-after, 0s\)/);
  });

  // #1331: this asked for the ungated selector, which no rule has, so it passed whatever the CSS
  // said. Now every rule that fades the hero's food views must be gated off at motion none.
  it("turns the views with no fade at motion none (and so with reduced motion)", () => {
    const fading = [...rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => /transition/.test(m[2] ?? "") && (m[1] ?? "").includes(BOX))
      .flatMap((m) => (m[1] ?? "").split(",").map((sel) => sel.replace(/\s+/g, " ").trim()))
      .filter((sel) => sel.includes('[data-role="hero"]'));
    expect(fading.length).toBeGreaterThan(0);
    for (const sel of fading) expect(sel).toContain(':not([data-motion="none"])');
  });
});
