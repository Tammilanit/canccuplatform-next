/// <reference lib="dom" />
/**
 * A hold's timing strip (`.lanstage-strip`, r5-08a and r5-08b; #1230) in Chromium: beside a field
 * in the Screens card's narrow column its two parts keep one row, the quiet part's words wrapping
 * inside it, as the frame draws it; four parts on a phone may take two rows.
 */
import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { launch } from "./chromium.js";

const browser = await launch();
const css = readFileSync(new URL("../ui.css", import.meta.url), "utf8");

const part = (text: string, full = false) =>
  `<span class="lanstage-strip__part${full ? " lanstage-strip__part--full" : ""}">${text}</span>`;

/** How many rows the strip's parts take at `width` px. */
async function rows(width: number, parts: string): Promise<number> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const page = await browser.newPage({ viewport: { width: 1280, height: 600 } });
  try {
    await page.setContent(
      `<!doctype html><html><head><style>${css}</style></head><body class="lanstage-page">` +
        `<div style="width:${String(width)}px"><div class="lanstage-strip">${parts}</div></div></body></html>`,
    );
    return await page.$eval(".lanstage-strip", (s) => new Set([...s.children].map((c) => Math.round(c.getBoundingClientRect().top))).size); // prettier-ignore
  } finally {
    await page.close();
  }
}

describe.skipIf(browser === undefined)(
  "a hold's timing strip in Chromium",
  { timeout: 30_000 },
  () => {
    afterAll(async () => {
      await browser?.close();
    });

    it("keeps a field's two parts on one row in the Screens card's narrow column", async () => {
      expect(await rows(330, part("60 s", true) + part("then its box (the rail) for the rest of its 5 min"))).toBe(1); // prettier-ignore
      expect(await rows(330, part("45 s, over its box", true) + part("then it joins the photo wall"))).toBe(1); // prettier-ignore
    });

    it("lets four parts take two rows on a phone", async () => {
      const four = part("intro: the 4 finalists' cards in turn, 10 s each") + part("the final") + part("result") + part("Champion, full screen · 10 min", true); // prettier-ignore
      expect(await rows(1000, four)).toBe(1);
      expect(await rows(350, four)).toBeGreaterThan(1);
    });
  },
);
