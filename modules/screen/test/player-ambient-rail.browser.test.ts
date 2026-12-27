/// <reference lib="dom" />
/**
 * A crew message in Ambient's rail, the short box under the clock (#1644): stacked, its label over
 * a title at the hall's floor took more than the box's two rows, and the title ran into the box's
 * foot (Synthwave at 1920 × 1080; tight in the default look). There the card is one line, as in the
 * Hero layout's one-row rail, its title and body at their floors (contracts/screen.md,
 * Announcements). In Chromium, in both looks, at 1920 × 1080 and 2560 × 1440, in English and
 * Finnish and with a body too long for the line: every part drawn inside the box's padding (a cut
 * one ending in "…"), the title at 6 % of the short side and the body shown at 3.5 % or more.
 */
import { afterAll, describe, expect, it } from "vitest";
import { ambientWith } from "./ambient-kit.js";
import {
  bundle,
  draw,
  launch,
  plainCss,
  screenPage,
  synthwaveCss,
  tick,
} from "./player-browser.js";

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

const CARDS = [
  { title: "Pizza is here", body: "Collect at the café", level: "info", from_crew: true },
  { title: "Pizzat ovat täällä", body: "Hae ne kahvilasta", level: "info", from_crew: true },
  {
    title: "Doors close soon",
    body: "Pack your things, take your rubbish to the bins by the door and say goodbye to the crew",
    level: "info",
    from_crew: true,
  },
];
const LOOKS = { default: () => plainCss(), synthwave: () => synthwaveCss() };
const cases = (["default", "synthwave"] as const).flatMap((look) =>
  ([[1920, 1080], [2560, 1440]] as [number, number][]).flatMap((size) =>
    CARDS.map((card) => [`${look} ${size.join("×")} "${card.title}"`, look, size, card] as const),
  ),
); // prettier-ignore

/** The rail's card: its padding box, each part's drawn text, and the sizes of title and body. */
const measure = () => {
  const box = document.querySelector<HTMLElement>(
    '.lanstage-region[data-role="rail"] > .lanstage-widget--announcement',
  );
  if (box === null) throw new Error("no card in the rail");
  const s = getComputedStyle(box);
  const r = box.getBoundingClientRect();
  const inner = {
    top: r.top + parseFloat(s.paddingTop),
    bottom: r.bottom - parseFloat(s.paddingBottom),
    left: r.left + parseFloat(s.paddingLeft),
    right: r.right - parseFloat(s.paddingRight),
  };
  const parts: { name: string; top: number; bottom: number; right: number; cut: boolean; ellipsis: boolean }[] = []; // prettier-ignore
  for (const name of ["kicker", "title", "body"]) {
    const part = box.querySelector(`.lanstage-widget__${name}`);
    if (part === null || part.getClientRects().length === 0) continue;
    const range = document.createRange();
    range.selectNodeContents(part);
    const t = range.getBoundingClientRect();
    // A part that clips draws up to its own box: a range covers the whole line, the part cut off
    // past the box too (a body cut with "…" where the line runs out, as the contract has it).
    const ps = getComputedStyle(part);
    const end = ps.overflowX === "visible" ? t.right : Math.min(t.right, part.getBoundingClientRect().right); // prettier-ignore
    const cut = t.right > end + 0.5;
    parts.push({ name, top: t.top, bottom: t.bottom, right: end, cut, ellipsis: ps.textOverflow === "ellipsis" }); // prettier-ignore
  }
  const size = (name: string) =>
    parseFloat(getComputedStyle(box.querySelector(`.lanstage-widget__${name}`) as Element).fontSize); // prettier-ignore
  return { inner, parts, title: size("title"), body: size("body"), short: Math.min(innerWidth, innerHeight) }; // prettier-ignore
};

describe.skipIf(browser === undefined)("a crew message in Ambient's rail", { timeout: 120_000 }, () => {
  it.each(cases)("fits the box at the floors: %s", async (_, look, size, card) => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const state = ambientWith(card) as { time: string };
    const page = await screenPage(browser, code, size, Date.parse(state.time), await LOOKS[look]());
    try {
      await draw(page, state);
      await page.waitForTimeout(2500);
      await tick(page, 0);
      const got = await page.evaluate(measure);
      expect(got.parts.map((p) => p.name)).toEqual(["kicker", "title", "body"]);
      for (const p of got.parts) {
        expect(p.top, `${p.name} under the box's top padding`).toBeGreaterThanOrEqual(got.inner.top - 1);
        expect(p.bottom, `${p.name} over the box's foot padding`).toBeLessThanOrEqual(got.inner.bottom + 1);
        expect(p.right, `${p.name} inside the box`).toBeLessThanOrEqual(got.inner.right + 1);
        if (p.cut) expect(p.ellipsis, `${p.name} cut ends in "…"`).toBe(true);
      }
      expect(got.title / got.short).toBeGreaterThanOrEqual(0.06 - 0.001);
      expect(got.body / got.short).toBeGreaterThanOrEqual(0.035 - 0.001);
    } finally {
      await page.close();
    }
  });
}); // prettier-ignore
