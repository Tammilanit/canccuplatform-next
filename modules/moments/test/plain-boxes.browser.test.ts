/// <reference lib="dom" />
/**
 * Fewer boxes on the Moments pages, in Chromium (#1697): the priorities order, a cue's sounds and
 * the cue list on a phone are rows with dividers, never boxes inside their panel; a scene's crew
 * button keeps its natural width on a desk and fills the width on a phone. The pages are the
 * server's own views with the module's CSS.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "playwright-core";
import { afterAll, describe, expect, it } from "vitest";
import type { Html } from "@lanstage/ui";
import { DEFAULT_AIR } from "../src/air-settings.js";
import { DEFAULT_TIMES } from "../src/times.js";
import { DEFAULT_ORDER } from "../src/arbiter.js";
import { prioritiesView } from "../src/settings-views.js";
import { cueEditor } from "../src/cues/cue-form.js";
import { cueList } from "../src/cues/list-view.js";
import { BUILTIN_CUES, DEFAULT_SOUND_SETTINGS } from "../src/cues/catalog.js";
import type { LibraryView } from "../src/cues/views.js";
import { PRESETS } from "../src/scenes.js";
import { crewButtons } from "../src/scene-views.js";
import { launch } from "./chromium.js";

const browser = await launch();
const file = (url: URL | string) => readFileSync(url, "utf8");
const css = [
  file(createRequire(import.meta.url).resolve("@lanstage/ui/ui.css")),
  ...["moments", "organiser", "on-air", "sound-desk", "sound-desk-lists", "sound-desk-pages"].map(
    (n) => file(new URL(`../static/${n}.css`, import.meta.url)),
  ),
].join("\n");

const LIBRARY: LibraryView[] = ["gong", "drum-roll", "chime-soft"].map((id) => ({
  id,
  title: id,
  url: `/moments/sounds/${id}.ogg`,
  length_ms: 4000,
  source: "pack",
  used_by: [],
  warning: null,
}));
const CUES = BUILTIN_CUES.map((c) => ({ ...c, sounds: ["gong", "drum-roll"], revision: 0 }));

async function open(body: Html, width: number): Promise<Page> {
  if (browser === undefined) throw new Error("the suite runs only with a browser");
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.setContent(
    `<!doctype html><html><head><meta name="viewport" content="width=device-width"><style>${css}</style></head><body class="lanstage-page"><main class="lanstage-main" style="padding:1rem">${String(body)}</main></body></html>`,
  );
  return page;
}

/** Each row's side and top borders: a divided list has no side border and a top line after the first. */
const borders = (page: Page, sel: string) =>
  page.$$eval(sel, (rows) =>
    rows.map((r) => {
      const s = getComputedStyle(r);
      return { left: parseFloat(s.borderLeftWidth), top: parseFloat(s.borderTopWidth) };
    }),
  );
const divided = (rows: { left: number; top: number }[]) => {
  expect(rows.length).toBeGreaterThan(2);
  for (const r of rows) expect(r.left).toBe(0);
  for (const r of rows.slice(1)) expect(r.top).toBeGreaterThan(0);
};

describe.skipIf(browser === undefined)("fewer boxes on the Moments pages (#1697)", () => {
  afterAll(async () => {
    await browser?.close();
  });

  it.each([1280, 390])("draws the priorities order as divided rows at %i px", async (width) => {
    const page = await open(
      prioritiesView({
        scope: "",
        order: DEFAULT_ORDER,
        draft: false,
        zones: ["main"],
        zoneName: (z) => z,
        own: [],
        revision: 0,
        air: DEFAULT_AIR,
        times: DEFAULT_TIMES,
        preview: null,
        rules: [],
        cues: [],
        canWrite: true,
      }),
      width,
    );
    divided(await borders(page, ".moments-order__row"));
    await page.close();
  });

  it.each([1280, 390])("draws a cue's sounds as divided rows at %i px", async (width) => {
    const seed = CUES.find((c) => c.name === "tournament.start");
    if (seed === undefined) throw new Error("no tournament.start");
    const page = await open(
      cueEditor({
        cue: { ...seed, sounds: ["gong", "drum-roll", "chime-soft"] },
        library: LIBRARY,
        settings: DEFAULT_SOUND_SETTINGS,
        zones: [{ key: "main", name: "Main hall" }],
        canTake: true,
      }),
      width,
    );
    divided(await borders(page, ".moments-chosen > li"));
    for (const p of await borders(page, ".moments-chosen .moments-player")) {
      expect(p.left).toBe(0);
      expect(p.top).toBe(0);
    }
    await page.close();
  });

  it("draws the cue list on a phone as divided rows, not cards", async () => {
    const page = await open(
      cueList({
        cues: CUES,
        settings: DEFAULT_SOUND_SETTINGS,
        library: LIBRARY,
        query: {},
        canWrite: true,
      }),
      390,
    );
    const rows = await borders(page, ".moments-cuelist:first-of-type .moments-cue");
    for (const r of rows) expect(r.left).toBe(0);
    const gaps = await page.$$eval(".moments-cue", (c) =>
      c.map((x) => parseFloat(getComputedStyle(x).marginBottom)),
    );
    for (const g of gaps) expect(g).toBe(0);
    await page.close();
  });

  it("keeps a scene's crew button its natural width on a desk, the full width on a phone", async () => {
    const button = (page: Page) =>
      page.$eval(".moments-crew__buttons .lanstage-button", (b) => ({
        width: b.getBoundingClientRect().width,
        room: (b.closest(".moments-crew__buttons") as Element).getBoundingClientRect().width,
      }));
    const desk = await open(crewButtons(PRESETS, null, "scenes"), 1280);
    const d = await button(desk);
    expect(d.width).toBeLessThan(200);
    const phone = await open(crewButtons(PRESETS, null, "scenes"), 390);
    const p = await button(phone);
    expect(p.width).toBeCloseTo(p.room, 0);
    await desk.close();
    await phone.close();
  });
});
