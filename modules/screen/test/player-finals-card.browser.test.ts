/**
 * Finals' news cards drawn in Chromium at 1920 × 1080 (#1723): each kind with 3, 8 and 12 teams,
 * in the default theme and Synthwave, and in a Finnish event's words; never cut, never under
 * 33 px (the meta step at 1080p), at most three pages (finals-card-kit.ts). `FINALS_SHOTS=<dir>`
 * also writes each as a PNG there, for the PR beside the drawings.
 */
import { mkdir } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { finalsCard } from "../src/compose/finals-card.js";
import { words } from "../src/compose/words.js";
import { claim, inBox, start, stop } from "./box-fill-kit.js";
import { entrancesDone } from "./player-browser.js";
import { SHOTS, THEMES, casesOf, expectWhole, look, speak } from "./finals-card-kit.js";

const CASES = casesOf(["three", "eight", "twelve"]);

const browser = await start();

describe.skipIf(browser === undefined)("Finals' news cards in Chromium", () => {
  beforeAll(async () => {
    if (SHOTS !== undefined) await mkdir(SHOTS, { recursive: true });
  });
  afterAll(stop);

  const cases = Object.keys(THEMES).flatMap((theme) => CASES.map((c) => [theme, ...c] as const));
  it.each(cases)(
    "%s: %s card, %s",
    async (theme, kind, format, read, content) => {
      // The Finnish words in the default theme, with 8 and 12 teams, where they are longest.
      const langs = theme === "default" && format !== "three" ? ["en", "fi"] : ["en"];
      for (const l of langs) {
        const view = finalsCard(read, content, words(l as "en" | "fi"));
        expect(view, `${kind} ${format}`).not.toBeNull();
        const css = await (THEMES[theme] as () => Promise<string>)();
        const drawn = await inBox(
          "Pulse hero",
          { claim: claim("hero", "finals_card", { ...content, ...view }) },
          async (page) => {
            await entrancesDone(page);
            if (SHOTS !== undefined) await page.screenshot({ path: `${SHOTS}/card-${kind}-${format}-${theme}${l === "fi" ? "-fi" : ""}.png` }); // prettier-ignore
            return look(page);
          },
          css,
          speak(l),
        );
        expectWhole(drawn, `${theme} ${kind} ${format} ${l}`, view);
      }
    },
    60_000,
  );
});
