/// <reference lib="dom" />
/**
 * The storyboard's food strip (#1183, clip 27), in Chromium: the order's info and its QR are two
 * views of a step (the info, then "Join the order" with its QR), so the QR never covers "Order
 * closes at …"; the step that enters with a flash settles to its card's own look; and while the
 * rest of the screen dims for the important step, the other boxes stay opaque, so the theme's sun
 * never shows through them. living-moments' strip (the CI's own) in the Dashboard's hero, its
 * steps given the transitions fade, slide, rise and flash, as the reel records it.
 */
import { readFile } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { bundle, draw, launch, screenPage, synthwaveCss, tick } from "./player-browser.js";
import { withMoments } from "./stack/living-moments.mjs";

interface Region {
  id: string;
  role: string | null;
  claim?: { starts_at: string; steps?: { duration_ms: number }[] } | null;
}
interface State {
  time: string;
  display: Record<string, unknown>;
  regions: Region[];
}
const DASH = JSON.parse(
  await readFile(new URL("fixtures/dashboard-state.json", import.meta.url), "utf8"),
) as State;

/** A QR for the strip to borrow: the Dashboard shows none (reel.mjs, withQr). */
const QR = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><rect width="21" height="21" fill="#fff"/><path d="M0 0h7v7H0z"/></svg>').toString("base64")}`; // prettier-ignore
const TRANSITIONS = ["fade", "slide", "rise", "flash"];
function strip(s: State): State {
  const fake = { id: "__qr", role: null, order: [0], widgets: [{ widget: "qr", view: { image_url: QR } }] } as Region; // prettier-ignore
  const out = withMoments("living-food")<State>({ ...s, regions: [...s.regions, fake] });
  const regions = out.regions.filter((r) => r.id !== "__qr");
  return {
    ...out,
    regions: regions.map((r) => (r.claim?.steps ? { ...r, claim: { ...r.claim, steps: r.claim.steps.map((st, i) => ({ ...st, transition: TRANSITIONS[i % 4] })) } } : r)), // prettier-ignore
  };
}

const browser = await launch();
const code = browser === undefined ? undefined : await bundle();
afterAll(async () => {
  await browser?.close();
});

const HERO = '.lanstage-region[data-role="hero"] > .lanstage-widget.lanstage-is-active';

/** The strip drawn at `at` ms after its first step starts; the step's length. */
async function open(at: number, effect?: unknown): Promise<{ page: Page; step: number }> {
  if (browser === undefined || code === undefined) throw new Error("no browser");
  const state = strip({ ...structuredClone(DASH), time: new Date().toISOString() });
  state.display = { ...state.display, motion_level: "lively", motion: "moderate" };
  const claim = state.regions.find((r) => r.role === "hero")?.claim;
  if (claim == null) throw new Error("no strip in the hero");
  if (effect !== undefined) Object.assign(claim, { effect });
  const start = Date.parse(claim.starts_at);
  const page = await screenPage(browser, code, [1920, 1080], start + at, await synthwaveCss());
  await draw(page, state);
  return { page, step: claim.steps?.[0]?.duration_ms ?? 0 };
}

const settle = (page: Page) =>
  page.evaluate(() => {
    for (const a of document.getAnimations())
      if (a.effect?.getTiming().iterations !== Infinity) a.finish();
  });

describe.skipIf(browser === undefined)("the storyboard's food strip", () => {
  it("shows the info, then the QR to join, never one over the other", async () => {
    const { page, step } = await open(100);
    try {
      const seen = { info: 0, qr: 0 };
      // The first two steps (order open, last call) carry the QR; every half second of them.
      for (let t = 100; t < 2 * step; t += 500) {
        await settle(page);
        const got = await page.$eval(HERO, (box) => {
          const shown = (sel: string) => {
            const el = box.querySelector(sel);
            if (el === null || getComputedStyle(el).visibility === "hidden") return null;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && Number(getComputedStyle(el).opacity) > 0 ? r : null; // prettier-ignore
          };
          const [lead, join] = [shown(".lanstage-widget__lead"), shown(".lanstage-widget__join")];
          const meet = lead !== null && join !== null && lead.left < join.right && join.left < lead.right && lead.top < join.bottom && join.top < lead.bottom; // prettier-ignore
          return { lead: lead !== null, join: join !== null, meet };
        });
        expect(got.meet, `at ${String(t)} ms`).toBe(false);
        if (got.lead) seen.info += 1;
        if (got.join) seen.qr += 1;
        await tick(page, 500);
      }
      expect(seen.info).toBeGreaterThan(0);
      expect(seen.qr).toBeGreaterThan(0);
    } finally {
      await page.close();
    }
  });

  it("settles the flash step to its card's look and dims the others without letting the stage through", async () => {
    const { page, step } = await open(0);
    try {
      // Into the fourth step (Pizza is here, a flash), its break-in under way.
      await tick(page, 3 * step + 300);
      const dim = await page.evaluate((hero) => {
        const layout = document.querySelector(".lanstage-layout");
        const others = [...document.querySelectorAll(".lanstage-layout > .lanstage-region")].filter((r) => r.querySelector(hero) === null && r.getClientRects().length > 0); // prettier-ignore
        for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
        return {
          breakin: layout?.hasAttribute("data-breakin") ?? false,
          opacity: others.map((r) => getComputedStyle(r).opacity),
          veil: others.map((r) => Number(getComputedStyle(r, "::after").opacity)),
        };
      }, HERO);
      expect(dim.breakin).toBe(true);
      expect(dim.opacity.length).toBeGreaterThan(1);
      expect(new Set(dim.opacity)).toEqual(new Set(["1"]));
      expect(dim.veil.every((v) => v > 0.3)).toBe(true);
      await settle(page);
      await tick(page, 2000);
      await settle(page);
      const ground = await page.$eval(HERO, (box) => ({
        flash: box.classList.contains("lanstage-step--flash"),
        color: getComputedStyle(box).backgroundColor,
        // The flash's own layer, gone once it has played.
        layer: getComputedStyle(box, "::before").opacity,
      }));
      expect(ground.flash).toBe(true);
      // The flash's ground was the theme's primary under its gradient; the card's own is not.
      expect(ground.color).not.toBe("rgb(255, 79, 216)");
      expect(ground.layer).toBe("0");
    } finally {
      await page.close();
    }
  });

  // The break-in's veil is a region's ::after, as a cue's frame and glow are (cues.css): a cued
  // region keeps its frame, before the break-in and during it.
  it("keeps a cued region's frame and glow, the break-in's veil never over it", async () => {
    const { page, step } = await open(1000, { name: "pop", hold_seconds: 120, fade_seconds: 10 });
    try {
      const frame = () =>
        page.$eval('.lanstage-region[data-role="hero"]', (r) => {
          const after = getComputedStyle(r, "::after");
          return { cue: r.classList.contains("lanstage-cue"), opacity: after.opacity, shadow: after.boxShadow }; // prettier-ignore
        });
      // Not settled: that would finish the frame's own fade, which waits out the cue's hold.
      const before = await frame();
      expect(before.cue).toBe(true);
      expect(before.opacity).toBe("1");
      expect(before.shadow).not.toBe("none");
      await tick(page, 3 * step - 700);
      const during = await frame();
      expect(await page.$eval(".lanstage-layout", (l) => l.hasAttribute("data-breakin"))).toBe(
        true,
      );
      expect(during.opacity).toBe("1");
      expect(during.shadow).not.toBe("none");
    } finally {
      await page.close();
    }
  });
});
