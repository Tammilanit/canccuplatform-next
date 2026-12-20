/// <reference lib="dom" />
/**
 * A finished solo final's winner slam (#1256): its place, name, cup points and score all fit the
 * stage on a portrait screen, with the reveal frames' own fit check (pvb-reveal.mjs revealFits:
 * no text past its box or under the stage's foot, the frame no taller than its stage).
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import { bundle, draw, launch, screenPage, synthwaveCss } from "./player-browser.js";
import { hand, revealFits } from "./stack/pvb-reveal.mjs";
import { DUEL_SESSION, WINNER_FINAL, bleedOwn } from "./stack/reveal-fixtures.mjs";

interface State {
  time: string;
  regions: unknown[];
}
const PORTRAIT = (
  JSON.parse(await readFile(new URL("fixtures/pulse-states.json", import.meta.url), "utf8")) as {
    portrait: State;
  }
).portrait;

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

describe.skipIf(browser === undefined)("a finished solo final's winner slam", () => {
  it("fits a portrait screen with its place, name, cup points and score", async () => {
    if (browser === undefined || code === undefined) throw new Error("no browser");
    const final = { ...DUEL_SESSION, is_final: true, name: "Demo Duel 1v1 final" };
    const state = hand(final, bleedOwn("winner", WINNER_FINAL))({ ...structuredClone(PORTRAIT), time: new Date().toISOString() }); // prettier-ignore
    const page = await screenPage(browser, code, [1080, 1920], Date.parse(state.time), await synthwaveCss()); // prettier-ignore
    try {
      await draw(page, state);
      const shown = await page.$$eval(
        ".lanstage-region--_full :is(.lanstage-widget__tr-points, .lanstage-widget__tr-score, .lanstage-widget__tr-name)",
        (els) => els.filter((e) => e.getClientRects().length > 0).map((e) => (e.getAttribute("class") ?? "").replace(/.*tr-/, "")),
      ); // prettier-ignore
      expect(shown).toEqual(expect.arrayContaining(["name", "points", "score"]));
      await revealFits(page);
    } finally {
      await page.close();
    }
  });
});
